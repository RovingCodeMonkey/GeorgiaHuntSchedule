/**
 * Every public land's outline and DNR's designated areas (`land-outlines`), one load for all lands (no
 * season). A fetch reads Georgia DNR's hunting map, DNR's 2018 layer, the Fish and Wildlife Service's
 * refuges, the Defense Department's installations, USGS PAD-US and the Corps' lakes and parks (nine slow
 * requests), matches them to our lands as they are now (`buildLandOutlines`) and archives the raw
 * layers; the load's input is what the two committed files hold (`seed/land-shapes.geojson`,
 * `seed/land-areas.geojson`), so the seed rule applies those at start-up. The daily check asks the
 * hunting map's Boundary, Designated_Areas and Dove_Fields layers when they were last edited (monthly)
 * and fetches only when one moved. Staff shapes and hidden outlines always win over a load.
 */
import { DNR_HUNTING_MAP_URL } from '../../config/defaults.js';
import { areaSqMi } from '../../domain/county-harvest.js';
import { EMPTY_PROBE, type ProbeState } from '../../domain/data-checks.js';
import { MAX_PREVIEW_CHANGES, type CellValue } from '../../domain/data-sources.js';
import { NotFoundError } from '../../domain/errors.js';
import {
  LandOutlinesLoadSchema,
  MANY_OUTLINES_LOST,
  OUTLINE_AREA_TOLERANCE,
  withoutFetchTimes,
  type LandOutlinesLoad,
} from '../../domain/land-outline-load.js';
import { LAND_AREAS_FORMAT, LAND_AREAS_SEED_KEY } from '../../domain/land-areas.js';
import {
  LAND_SHAPES_SEED_KEY,
  OUTLINE_SOURCES,
  type OutlineBasis,
  type PublishedLandShapes,
} from '../../domain/land-outlines.js';
import { areaKey } from '../../parser/text.js';
import { outlineBuildOf, storeLandOutlines } from '../land-outlines.js';
import { seedLandEcoregions } from '../mast.js';
import { defineSource, diffRows, sha256, type DataSourceDeps, type Fetched } from './types.js';

/** The hunting map's layers the check watches: Boundary, Designated_Areas, Dove_Fields. */
const WATCHED_LAYERS = { boundary: 14, areas: 16, dove: 17 } as const;
/**
 * Requests one fetch makes (three hunting map layers, DNR's 2018 layer, the refuges, the installations,
 * PAD-US, USACE's lakes and parks).
 */
const FETCH_REQUESTS = 9;

const BASIS_LABELS: Record<OutlineBasis, string> = {
  own: 'Its own',
  parent: 'Its parent’s (a guess)',
  split: 'Part of a larger outline (a guess)',
  corps: 'Corps land, worked out',
  outside: 'Outside the lands in it, worked out',
  'corps-areas': 'Corps hunting areas, from its maps',
  'corps-approx': 'Corps hunting areas, fitted to its maps (approximate)',
};

export const landOutlines = defineSource<LandOutlinesLoad>({
  key: 'land-outlines',
  name: 'Land outlines (DNR, federal maps)',
  description:
    'Each public land’s outline and DNR’s marked areas (no-hunting zones, archery areas…), from Georgia DNR’s hunting map, its 2018 layer, the Fish and Wildlife Service’s refuges, the Defense Department’s installations and USGS PAD-US.',
  publisher: 'Georgia DNR, USFWS, DoD, USGS',
  seasonal: false,
  seedFileLabels: ['Outlines', 'Marked areas'],
  inputSchema: LandOutlinesLoadSchema,

  // What the layers said, not when we asked.
  inputHash: (input) => sha256(JSON.stringify(withoutFetchTimes(input))),

  canFetch: (deps) => deps.landOutlineSource !== null,

  async fetch(_season, deps) {
    if (!deps.landOutlineSource) throw new NotFoundError('DNR fetches are turned off on this server');
    return fetchedOf(await deps.landOutlineSource.fetch(), deps);
  },

  check: {
    canCheck: (deps) => deps.landOutlineSource !== null,
    // DNR edits its hunting map a few times a year.
    everyDays: () => 30,
    async run(ctx) {
      const source = ctx.deps.landOutlineSource;
      if (!source) throw new NotFoundError('DNR fetches are turned off on this server');
      const probes: Record<string, ProbeState> = {};
      const moved: string[] = [];
      for (const [name, layer] of Object.entries(WATCHED_LAYERS)) {
        const edited = await ctx.probes.layerEdited(`${DNR_HUNTING_MAP_URL}/${String(layer)}`);
        probes[name] = { ...EMPTY_PROBE, dataLastEdit: edited };
        if (edited === null || edited !== (ctx.previous[name] ?? EMPTY_PROBE).dataLastEdit) moved.push(name);
      }
      if (moved.length === 0) {
        return { probes, changed: false, found: [], note: null, message: 'The hunting map hasn’t changed' };
      }
      for (let i = 0; i < FETCH_REQUESTS; i++) ctx.spend();
      const fetched = await fetchedOf(await source.fetch(), ctx.deps);
      return {
        probes,
        changed: true,
        found: [{ season: null, fetched }],
        note: null,
        message: `The hunting map changed (${moved.join(', ')}); fetched every layer`,
      };
    },
  },

  async preview(input, _season, deps) {
    const lands = await deps.stores.publicLands.listDetailed();
    const landKeys = new Set(lands.map((l) => l.nameKey));
    const current = await deps.stores.dataLoads.current('land-outlines', null);
    const before = current ? rows(LandOutlinesLoadSchema.parse(current.input)) : new Map<string, Row>();
    const after = rows(input);
    // A land whose outline grew or shrank by under 5 % reads as unchanged: the source re-thinned it.
    for (const [key, row] of after) {
      const old = before.get(key)?.cells['Area (sq mi)'];
      const now = row.cells['Area (sq mi)'];
      if (typeof old === 'number' && typeof now === 'number' && within(old, now)) row.cells['Area (sq mi)'] = old;
    }
    const diff = diffRows(before, after, MAX_PREVIEW_CHANGES);

    const features = input.outlines.features;
    const outlined = new Set(features.map((f) => areaKey(f.properties.land)));
    const withoutOutline = lands
      .filter((l) => !outlined.has(l.nameKey))
      .map((l) => l.name)
      .sort((a, b) => a.localeCompare(b));
    const unknown = [
      ...new Set(
        [...features, ...input.areas.features].map((f) => f.properties.land).filter((n) => !landKeys.has(areaKey(n))),
      ),
    ].sort((a, b) => a.localeCompare(b));
    const held = await heldBack(deps, diff.changes);

    const warnings: string[] = [];
    if (withoutOutline.length > 0) {
      warnings.push(`Without an outline (${String(withoutOutline.length)}): ${withoutOutline.join(', ')}`);
    }
    if (current && diff.counts.removed > MANY_OUTLINES_LOST) {
      warnings.push(`${String(diff.counts.removed)} lands lose their outline: check DNR’s map before applying`);
    }
    if (held.length > 0) {
      warnings.push(`Staff’s shape or a hidden outline is kept, so this change won’t show there: ${held.join(', ')}`);
    }
    const errors = features.length === 0 ? ['The layers outlined none of our lands'] : [];

    const guessed = features.filter((f) => f.properties.basis === 'parent' || f.properties.basis === 'split').length;
    const corps = features.filter((f) => f.properties.basis === 'corps').length;
    const outside = features.filter((f) => f.properties.basis === 'outside').length;
    const corpsAreas = features.filter(
      (f) => f.properties.basis === 'corps-areas' || f.properties.basis === 'corps-approx',
    ).length;
    return {
      ...diff,
      facts: [
        { label: 'Public lands', value: lands.length },
        { label: 'With an outline of their own', value: features.length - guessed - corps - outside - corpsAreas },
        { label: 'With a guessed outline', value: guessed },
        { label: 'Corps land, worked out from federal maps', value: corps },
        { label: 'Corps hunting areas, from the project’s maps', value: corpsAreas },
        { label: 'National forest outside its WMAs, worked out', value: outside },
        { label: 'Without an outline', value: withoutOutline.length },
        { label: 'Marked areas', value: input.areas.features.length },
        { label: 'Sources', value: input.outlines.sources.map((s) => s.name).join('; ') },
      ],
      notMatched: unknown,
      looseMatches: [],
      errors,
      warnings,
    };
  },

  async apply(input, _season, deps) {
    await storeLandOutlines(deps.stores, input, hashesOf(input, deps), deps.logger);
    // A land's survey ecoregion is read inside its outline: work them out again now, not at the next start.
    const ecoregions = (await deps.mastSeeds?.ecoregions()) ?? null;
    await seedLandEcoregions(deps.stores, ecoregions, await deps.countyOutlines(), deps.logger);
  },

  storedSeasons: () => Promise.resolve([]),

  /**
   * Whether the database holds these very files already (loaded before loads were recorded): then the
   * seed rule records them without writing. Outlines from an older file are applied again.
   */
  async hasData(_season, deps) {
    const shapes = await deps.landShapeSeeds?.read();
    const areas = await deps.landAreaSeeds?.read();
    if (!shapes || !areas) return (await deps.stores.outlines.seedHash(LAND_SHAPES_SEED_KEY)) !== null;
    return (
      (await deps.stores.outlines.seedHash(LAND_SHAPES_SEED_KEY)) === shapes.sha256 &&
      (await deps.stores.outlines.seedHash(LAND_AREAS_SEED_KEY)) === areas.sha256
    );
  },

  async seeds(deps) {
    const shapes = await deps.landShapeSeeds?.read();
    if (!shapes) return [];
    const areas = await deps.landAreaSeeds?.read();
    const input: LandOutlinesLoad = {
      outlines: shapes.seed,
      areas: areas?.seed ?? {
        type: 'FeatureCollection',
        format: LAND_AREAS_FORMAT,
        sources: shapes.seed.sources,
        features: [],
      },
    };
    return [{ season: null, input, sourceUrl: DNR_HUNTING_MAP_URL }];
  },

  seedFile(input, _season, _meta, deps: DataSourceDeps) {
    if (!deps.landShapeSeeds || !deps.landAreaSeeds) {
      throw new NotFoundError('Seed files are not available on this server');
    }
    return [deps.landShapeSeeds.text(input.outlines), deps.landAreaSeeds.text(input.areas)];
  },
});

/** The layers matched to our lands, with the raw layers to archive. */
async function fetchedOf(published: PublishedLandShapes, deps: DataSourceDeps): Promise<Fetched<LandOutlinesLoad>> {
  const corpsAreas = (await deps.corpsAreaSeeds?.read()) ?? null;
  const build = await outlineBuildOf(deps.stores, deps.profile, published, corpsAreas, deps.buildOutlines ?? undefined);
  return {
    input: { outlines: build.seed, areas: build.areas },
    sourceUrl: DNR_HUNTING_MAP_URL,
    files: [{ bytes: new TextEncoder().encode(JSON.stringify(published)), ext: 'json' }],
  };
}

/** What `seed_files` records: the committed text's hashes, so start-up can tell the files are loaded. */
function hashesOf(input: LandOutlinesLoad, deps: DataSourceDeps): { outlines: string; areas: string } {
  return {
    outlines: deps.landShapeSeeds
      ? sha256(deps.landShapeSeeds.text(input.outlines).text)
      : sha256(JSON.stringify(input.outlines)),
    areas: deps.landAreaSeeds ? sha256(deps.landAreaSeeds.text(input.areas).text) : sha256(JSON.stringify(input.areas)),
  };
}

const within = (before: number, after: number): boolean =>
  before === after || (before > 0 && Math.abs(after - before) / before <= OUTLINE_AREA_TOLERANCE);

/** Lands among the changes whose seed outline staff replaced or hid. */
async function heldBack(
  deps: DataSourceDeps,
  changes: readonly { readonly key: string; readonly label: string }[],
): Promise<string[]> {
  if (changes.length === 0) return [];
  const lands = await deps.stores.publicLands.listDetailed();
  const byKey = new Map(lands.map((l) => [l.nameKey, l.id]));
  const ids = changes.flatMap((c) => {
    const id = byKey.get(c.key.slice('land:'.length));
    return id === undefined ? [] : [{ id, label: c.label }];
  });
  const stored = await deps.stores.outlines.forLands(ids.map((x) => x.id));
  return ids
    .filter((x) => {
      const outline = stored.get(x.id);
      return outline !== undefined && !outline.shown;
    })
    .map((x) => x.label)
    .sort((a, b) => a.localeCompare(b));
}

interface Row {
  label: string;
  cells: Record<string, CellValue>;
}

/** One row per land with an outline, keyed by its name key. */
function rows(input: LandOutlinesLoad): Map<string, Row> {
  const areaCounts = new Map<string, number>();
  for (const f of input.areas.features) {
    const key = areaKey(f.properties.land);
    areaCounts.set(key, (areaCounts.get(key) ?? 0) + 1);
  }
  return new Map(
    input.outlines.features.map((f) => {
      const key = areaKey(f.properties.land);
      return [
        `land:${key}`,
        {
          label: f.properties.land,
          cells: {
            Source: OUTLINE_SOURCES[f.properties.source],
            'Source name': f.properties.source_name,
            Outline: BASIS_LABELS[f.properties.basis],
            Shows: f.properties.parent,
            'Area (sq mi)': Math.round(areaSqMi(f.geometry) * 100) / 100,
            'Marked areas': areaCounts.get(key) ?? 0,
          },
        },
      ];
    }),
  );
}
