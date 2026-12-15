/**
 * US Army Corps of Engineers lakes (`domain/corps.ts`): each project's permit, rules in brief, contact
 * and the hunts its published rules allow. A short list a person keeps from the projects' pages, so
 * staff type it in the admin area (a form started from the applied list); committed as
 * `seed/corps-lands.json`. The preview has one row per project and counts the Corps hunts the latest
 * hunt year gains or loses; applying stores the list and rebuilds every season's Corps hunts.
 */
import { MAX_PREVIEW_CHANGES, type CellValue } from '../../domain/data-sources.js';
import { CorpsLandsSeedSchema, type CorpsLand, type CorpsLandsSeed, type CorpsProject } from '../../domain/corps.js';
import { NotFoundError } from '../../domain/errors.js';
import { corpsRowsIn, rebuildAllCorpsHunts } from '../corps.js';
import { seasonLabel } from '../harvest-stats.js';
import { defineSource, diffRows, sha256, type DataSourceDeps } from './types.js';

const PERMIT_LABELS: Readonly<Record<CorpsProject['permit']['needed'], string>> = {
  yes: 'Needed',
  some: 'In some areas',
  no: 'Not needed',
  unknown: 'Not stated',
};

/** "Deer (Archery), Turkey". */
function huntsCell(project: CorpsProject): string | null {
  if (project.hunts.length === 0) return null;
  return project.hunts
    .map((h) => {
      const how = [h.weapon, h.during === null ? null : `during ${h.during}`].filter((p) => p !== null).join(', ');
      return how === '' ? h.animal : `${h.animal} (${how})`;
    })
    .join('; ');
}

function rowsOf(
  projects: readonly CorpsProject[],
  landOf: (project: CorpsProject) => string | null,
): Map<string, { label: string; cells: Record<string, CellValue> }> {
  return new Map(
    projects.map((p) => [
      p.key,
      {
        label: p.name,
        cells: {
          Land: landOf(p),
          Permit: PERMIT_LABELS[p.permit.needed],
          'Permit details': p.permit.text,
          Hunts: huntsCell(p),
          Rules: p.rules.length,
          Phone: p.phone,
          'As of': p.as_of,
        },
      },
    ]),
  );
}

export const corpsLands = defineSource<CorpsLandsSeed>({
  key: 'corps-lands',
  name: 'Corps of Engineers lakes',
  description:
    'Each Corps lake’s permit, rules and the hunts its rules allow (the site makes those hunts from Georgia’s seasons).',
  publisher: 'US Army Corps of Engineers',
  seasonal: false,
  inputSchema: CorpsLandsSeedSchema,

  inputHash: (input) => sha256(JSON.stringify(input)),

  canFetch: () => false,

  form: { formSourceUrl: () => null },

  async preview(input, _season, deps) {
    const lands = await deps.stores.publicLands.listDetailed();
    const byName = new Map(lands.map((l) => [l.name.toLowerCase(), l]));
    const stored = await deps.stores.corps.projects();
    const storedLand = new Map(stored.map((s) => [s.project.key, s.publicLandId]));
    const landName = new Map(lands.map((l) => [l.id, l.name]));

    const before = rowsOf(
      stored.map((s) => s.project),
      (p) => {
        const id = storedLand.get(p.key);
        return id === null || id === undefined ? null : (landName.get(id) ?? null);
      },
    );
    const after = rowsOf(input.projects, (p) => byName.get(p.land.toLowerCase())?.name ?? null);
    const diff = diffRows(before, after, MAX_PREVIEW_CHANGES);

    const errors: string[] = [];
    const warnings: string[] = [];
    const newLands: CorpsLand[] = [];
    for (const p of input.projects) {
      const land = byName.get(p.land.toLowerCase());
      if (!land) {
        errors.push(`${p.name}: no public land is named “${p.land}”`);
        continue;
      }
      newLands.push({ publicLandId: land.id, name: land.name, counties: land.counties, project: p });
    }

    const facts: { label: string; value: number }[] = [
      { label: 'Projects', value: input.projects.length },
      { label: 'Projects with hunts', value: input.projects.filter((p) => p.hunts.length > 0).length },
    ];
    const season = Math.max(0, ...(await deps.stores.hunts.seasons()));
    if (season > 0) {
      const oldLands: CorpsLand[] = stored.flatMap((s) => {
        const land = s.publicLandId === null ? undefined : lands.find((l) => l.id === s.publicLandId);
        return land ? [{ publicLandId: land.id, name: land.name, counties: land.counties, project: s.project }] : [];
      });
      const rowsFor = await corpsRowsIn(deps.stores, deps.profile.corps, season, [...oldLands, ...newLands]);
      const was = rowsFor(oldLands);
      const will = rowsFor(newLands);
      facts.push(
        { label: `Corps hunts (${seasonLabel(season)})`, value: will.length },
        { label: 'Before', value: was.length },
      );
      for (const land of newLands) {
        for (const wanted of land.project.hunts) {
          const made = will.some((r) => r.publicLandId === land.publicLandId && r.animal === wanted.animal);
          if (!made) {
            warnings.push(
              `${land.project.name}: ${wanted.animal} makes no hunt in ${seasonLabel(season)} (no Georgia seasons found, or the booklet lists it there)`,
            );
          }
        }
      }
    }
    return { ...diff, facts, notMatched: [], looseMatches: [], errors, warnings };
  },

  async apply(input, _season, deps) {
    const { unknownLands } = await deps.stores.corps.replace(input.projects);
    if (unknownLands.length > 0) deps.logger.warn('Corps projects on unknown lands', { lands: unknownLands });
    const done = await rebuildAllCorpsHunts(deps.stores, deps.profile.corps);
    deps.logger.info('rebuilt Corps hunts', { ...done });
  },

  storedSeasons: () => Promise.resolve([]),

  async hasData(_season, deps) {
    return (await deps.stores.corps.projects()).length > 0;
  },

  async seeds(deps) {
    const seed = await deps.corpsSeeds?.read();
    return seed ? [{ season: null, input: seed, sourceUrl: null }] : [];
  },

  seedFile(input, _season, _meta, deps: DataSourceDeps) {
    if (!deps.corpsSeeds) throw new NotFoundError('Seed files are not available on this server');
    return deps.corpsSeeds.text(input);
  },
});
