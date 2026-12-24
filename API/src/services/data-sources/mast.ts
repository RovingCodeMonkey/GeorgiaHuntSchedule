/**
 * DNR's north Georgia acorn survey (domain/mast.ts) as two data sources sharing `seed/mast-ga.json`:
 *
 * - `mast`: one survey a hunt year (September), typed by staff from DNR's PDF in a grid started from
 *   the routes of the year before. Nothing parses the PDF: 25 rows of Good/Fair/Poor are faster to
 *   type than a parser is to check. The check looks at DNR's bear page and leaves a note when it links
 *   a survey PDF we don't hold.
 * - `mast-routes`: our own table of which public land each route describes (a WMA's own route, or a
 *   region route near every WMA in its counties). Applying it rebuilds the route → land links.
 *
 * Routes are applied before surveys (SOURCE_KEYS order), so a fresh database takes both seed parts.
 */
import { countyKey } from '../../domain/county-graph.js';
import { EMPTY_PROBE } from '../../domain/data-checks.js';
import { MAX_PREVIEW_CHANGES, type CellValue } from '../../domain/data-sources.js';
import { NotFoundError } from '../../domain/errors.js';
import {
  MAST_COLUMNS,
  MAST_ECOREGIONS,
  MAST_FORMAT,
  MAST_SOURCE,
  MastRoutesInputSchema,
  MastSeedSchema,
  MastSurveySchema,
  type MastColumn,
  type MastRatings,
  type MastRoute,
  type MastRoutesInput,
  type MastSeed,
  type MastSurvey,
} from '../../domain/mast.js';
import { matchMastRoutes } from '../mast.js';
import { staffInputs } from './staff-loads.js';
import { defineSource, diffRows, sha256, type CheckResult, type DataSourceDeps } from './types.js';

/** DNR's bear page, which links the latest survey's PDF (and keeps only that one). */
export const BEAR_INFO_URL = 'https://georgiawildlife.com/bear-info';

const COLUMN_LABELS: Readonly<Record<MastColumn, string>> = {
  white_oak: 'White oak',
  red_oak: 'Red oak',
  chestnut_oak: 'Chestnut oak',
  total_oak: 'Total oak',
  hickory: 'Hickory',
};

interface Row {
  label: string;
  cells: Record<string, CellValue>;
}

const ratingCells = (r: MastRatings): Record<string, CellValue> =>
  Object.fromEntries(MAST_COLUMNS.map((c) => [COLUMN_LABELS[c], r[c]]));

/** A survey as preview rows: the survey's date and PDF, each route, each ecoregion, the total. */
function surveyRows(s: MastSurvey | null): Map<string, Row> {
  const rows = new Map<string, Row>();
  if (!s) return rows;
  rows.set('survey', { label: 'Survey', cells: { 'Surveyed on': s.surveyed_on, PDF: s.pdf } });
  for (const r of s.routes) rows.set(`route:${r.route}`, { label: r.route, cells: ratingCells(r) });
  for (const r of s.ecoregions) {
    rows.set(`eco:${r.ecoregion}`, { label: `Region: ${MAST_ECOREGIONS[r.ecoregion]}`, cells: ratingCells(r) });
  }
  rows.set('total', { label: 'North Georgia', cells: ratingCells(s.north_georgia) });
  return rows;
}

const blank = (r: MastRatings): boolean => MAST_COLUMNS.every((c) => r[c] === null);

/**
 * What a load's seed file starts from: the committed file (else the stored copy, else nothing) with the
 * surveys staff applied.
 */
async function baseFile(deps: DataSourceDeps): Promise<MastSeed> {
  const committed = await deps.mastSeeds?.read();
  const stored = await deps.stores.mast.stored();
  const staff = (await staffInputs('mast', await deps.stores.mast.seasons(), deps)).map((input) =>
    MastSurveySchema.parse(input),
  );
  return {
    format: MAST_FORMAT,
    source: committed?.source ?? MAST_SOURCE,
    routes: stored?.routes.length ? stored.routes : (committed?.routes ?? []),
    surveys: staff.reduce(withSurvey, committed?.surveys ?? stored?.surveys ?? []),
  };
}

/** The surveys with one put in, oldest first. */
function withSurvey(surveys: readonly MastSurvey[], survey: MastSurvey): MastSurvey[] {
  return [...surveys.filter((s) => s.season !== survey.season), survey].sort((a, b) => a.season - b.season);
}

function seedText(seed: MastSeed, deps: DataSourceDeps): { name: string; text: string } {
  if (!deps.mastSeeds) throw new NotFoundError('Seed files are not available on this server');
  return deps.mastSeeds.text(MastSeedSchema.parse(seed));
}

export const mast = defineSource<MastSurvey>({
  key: 'mast',
  name: 'Acorn survey',
  description:
    'DNR’s September acorn and hickory nut ratings per route, region and north Georgia (the acorn line on bear hunts and the area page’s panel).',
  publisher: 'Georgia DNR',
  seasonal: true,
  inputSchema: MastSurveySchema,

  inputHash: (survey) => {
    const s = MastSurveySchema.parse(survey);
    return sha256(
      JSON.stringify({
        ...s,
        routes: [...s.routes].sort((a, b) => a.route.localeCompare(b.route)),
        ecoregions: [...s.ecoregions].sort((a, b) => a.ecoregion.localeCompare(b.ecoregion)),
      }),
    );
  },

  canFetch: () => false,

  form: { formSourceUrl: (survey) => survey.pdf },

  check: {
    canCheck: () => true,
    // DNR posts the survey in September; weekly through November, else monthly.
    everyDays: (today) => (['09', '10', '11'].includes(today.slice(5, 7)) ? 7 : 30),
    async run(ctx): Promise<CheckResult<MastSurvey>> {
      const previous = ctx.previous.page ?? EMPTY_PROBE;
      const page = await ctx.probes.page(BEAR_INFO_URL, previous);
      if (page.notModified) {
        return {
          probes: { page: previous },
          changed: false,
          found: [],
          note: null,
          message: 'The page hasn’t changed',
        };
      }
      const pdfs = surveyPdfs(page.body, BEAR_INFO_URL);
      const probe = {
        ...EMPTY_PROBE,
        etag: page.etag,
        lastModified: page.lastModified,
        contentSha256: sha256(pdfs.join('\n')),
      };
      const held = new Set((await ctx.deps.stores.mast.stored())?.surveys.map((s) => s.pdf) ?? []);
      const fresh = pdfs.filter((url) => !held.has(url));
      if (pdfs.length === 0) {
        return {
          probes: { page: probe },
          changed: previous.contentSha256 !== probe.contentSha256,
          found: [],
          note: 'DNR’s bear page links no acorn survey PDF any more: look at the page',
          message: 'No survey PDF on the page',
        };
      }
      if (fresh.length === 0 || probe.contentSha256 === previous.contentSha256) {
        return {
          probes: { page: probe },
          changed: false,
          found: [],
          note: null,
          message: fresh.length === 0 ? 'The survey we hold is the latest' : 'No new survey PDF',
        };
      }
      return {
        probes: { page: probe },
        changed: true,
        found: [],
        note: `DNR posted an acorn survey we don’t hold: ${fresh.join(', ')}. Type it in with Enter a survey.`,
        message: 'A new survey PDF',
      };
    },
  },

  async expected(deps, today) {
    const year = Number(today.slice(0, 4));
    if (today.slice(5) < '10-01') return null;
    const seasons = await deps.stores.mast.seasons();
    return seasons.includes(year) ? null : `DNR’s ${String(year)} acorn survey usually appears in September`;
  },

  async preview(input, season, deps) {
    const stored = await deps.stores.mast.stored();
    const routes = new Set((stored?.routes ?? []).map((r) => r.route));
    const errors: string[] = [];
    if (season !== input.season) {
      errors.push(`The survey says ${String(input.season)}, but the load is for ${String(season)}`);
    }
    const names = input.routes.map((r) => r.route);
    for (const name of new Set(names.filter((n, i) => names.indexOf(n) !== i))) errors.push(`${name} is listed twice`);
    for (const name of names.filter((n) => !routes.has(n))) {
      errors.push(`${name} isn’t in the route table: add it there first (Acorn survey routes)`);
    }
    const ecoregions = input.ecoregions.map((r) => r.ecoregion);
    if (new Set(ecoregions).size !== ecoregions.length) errors.push('A region is listed twice');

    const warnings: string[] = [];
    const missing = [...routes].filter((r) => !names.includes(r)).sort();
    if (missing.length > 0) warnings.push(`Not in this survey (DNR didn’t rate them?): ${missing.join(', ')}`);
    const empty = input.routes.filter(blank).map((r) => r.route);
    if (empty.length > 0) warnings.push(`No ratings typed for: ${empty.join(', ')}`);
    if (blank(input.north_georgia)) warnings.push('No north Georgia ratings typed');

    const old = stored?.surveys.find((s) => s.season === input.season) ?? null;
    const diff = diffRows(surveyRows(old), surveyRows(input), MAX_PREVIEW_CHANGES);
    return {
      ...diff,
      facts: [
        { label: 'Routes rated', value: input.routes.length },
        { label: 'Regions', value: input.ecoregions.length },
        { label: 'Surveyed on', value: input.surveyed_on },
      ],
      notMatched: [],
      looseMatches: [],
      errors,
      warnings,
    };
  },

  async apply(input, _season, deps) {
    await deps.stores.mast.replaceSurvey(input);
  },

  storedSeasons: (deps) => deps.stores.mast.seasons(),

  async hasData(season, deps) {
    return season !== null && (await deps.stores.mast.seasons()).includes(season);
  },

  async seeds(deps) {
    const seed = await deps.mastSeeds?.read();
    return (seed?.surveys ?? []).map((s) => ({ season: s.season, input: s, sourceUrl: s.pdf }));
  },

  async seedFile(input, _season, _meta, deps) {
    const base = await baseFile(deps);
    return seedText({ ...base, surveys: withSurvey(base.surveys, input) }, deps);
  },
});

/** PDF links on DNR's bear page whose file name mentions the mast survey, made absolute. */
export function surveyPdfs(html: string, pageUrl: string): string[] {
  const found = new Set<string>();
  for (const match of html.matchAll(/href\s*=\s*["']([^"']+\.pdf)["']/gi)) {
    const href = match[1] ?? '';
    if (!/mast/i.test(decodeURIComponent(href))) continue;
    try {
      found.add(new URL(href, pageUrl).toString().replace(/^http:/, 'https:'));
    } catch {
      // Not a URL: skip it.
    }
  }
  return [...found].sort();
}

/** The route table as preview rows, with each route's land(s) as matched today. */
async function routeRows(routes: readonly MastRoute[], deps: DataSourceDeps): Promise<Map<string, Row>> {
  const { links } = await matchMastRoutes(deps.stores, { routes: [...routes] }, deps.profile);
  const names = new Map((await deps.stores.publicLands.listDetailed()).map((l) => [l.id, l.name]));
  return new Map(
    routes.map((r) => {
      const own = links.filter((l) => l.route === r.route && l.relation === 'own');
      const nearby = links.filter((l) => l.route === r.route && l.relation === 'nearby');
      return [
        r.route,
        {
          label: r.route,
          cells: {
            WMA: r.wma ?? '—',
            Counties: r.counties.join(', ') || '—',
            'Public land': own.map((l) => names.get(l.landId) ?? '?').join(', ') || (r.wma ? 'No match' : '—'),
            'Lands nearby': nearby.length,
          },
        },
      ];
    }),
  );
}

export const mastRoutes = defineSource<MastRoutesInput>({
  key: 'mast-routes',
  name: 'Acorn survey routes',
  description:
    'Which public land each acorn survey route describes: a WMA’s own route, or a region route near every WMA in its counties. Ours: DNR prints only route names.',
  publisher: 'Our own table',
  seasonal: false,
  inputSchema: MastRoutesInputSchema,

  inputHash: (input) => sha256(JSON.stringify([...input.routes].sort((a, b) => a.route.localeCompare(b.route)))),

  canFetch: () => false,

  form: { formSourceUrl: () => null },

  async preview(input, _season, deps) {
    const stored = await deps.stores.mast.stored();
    const georgia = await deps.countyNames();
    const known = new Set(
      (georgia.length > 0 ? georgia : (await deps.stores.lookups.list('county')).map((c) => c.name)).map(countyKey),
    );
    const names = new Set(input.routes.map((r) => r.route));

    const errors: string[] = [];
    for (const r of input.routes) {
      for (const c of r.counties.filter((c) => !known.has(countyKey(c)))) {
        errors.push(`${r.route}: ${c} isn’t one of our Georgia counties`);
      }
    }
    for (const s of stored?.surveys ?? []) {
      for (const r of s.routes.filter((r) => !names.has(r.route))) {
        errors.push(`${r.route} is in the ${String(s.season)} survey, so it can’t be removed`);
      }
    }

    const after = await routeRows(input.routes, deps);
    const warnings = [...after.values()]
      .filter((r) => r.cells['Public land'] === 'No match')
      .map((r) => `${r.label}: ${String(r.cells.WMA)} matches no public land, so the route shows on no area page`);
    const diff = diffRows(await routeRows(stored?.routes ?? [], deps), after, MAX_PREVIEW_CHANGES);
    return {
      ...diff,
      facts: [
        { label: 'Routes', value: input.routes.length },
        { label: 'On a WMA', value: input.routes.filter((r) => r.wma !== null).length },
        { label: 'Region routes', value: input.routes.filter((r) => r.wma === null).length },
      ],
      notMatched: [],
      looseMatches: [],
      errors,
      warnings,
    };
  },

  async apply(input, _season, deps) {
    const { links } = await matchMastRoutes(deps.stores, input, deps.profile);
    await deps.stores.mast.replaceRoutes(input.routes, links);
  },

  storedSeasons: () => Promise.resolve([]),

  async hasData(_season, deps) {
    return ((await deps.stores.mast.stored())?.routes.length ?? 0) > 0;
  },

  async seeds(deps) {
    const seed = await deps.mastSeeds?.read();
    return seed ? [{ season: null, input: { routes: seed.routes }, sourceUrl: null }] : [];
  },

  async seedFile(input, _season, _meta, deps) {
    return seedText({ ...(await baseFile(deps)), routes: input.routes }, deps);
  },
});
