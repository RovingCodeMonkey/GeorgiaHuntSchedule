/**
 * DNR's North Georgia Black Bear Harvest Summary (domain/county-harvest.ts) as the `bear` data
 * source: one load a hunt year, from the PDF staff upload (read by `parseBearSummary`: a cell is
 * filled only when it is certain, the rest is left for staff) or typed in the grid form. Applying
 * puts the season into the stored copy (`harvest_sources.source_json`) and rebuilds the bear tables
 * from it (`replaceBear`). The summary's zone chart revises earlier years, so a load's `zones`
 * replace the stored ones unless an older summary is being applied.
 *
 * The check reads DNR's Harvest Summaries page and leaves a note for a bear PDF newer than the
 * newest season held; it downloads nothing.
 */
import { countyKey, countyNeighbours } from '../../domain/county-graph.js';
import {
  BEAR_HARVEST_FORMAT,
  BEAR_SOURCE,
  BEAR_SOURCE_KEY,
  BEAR_ZONE_LAYER,
  BEAR_ZONES_FROM,
  BearHarvestSeedSchema,
  BearLoadSchema,
  BearSeasonSchema,
  type BearHarvestSeed,
  type BearLoad,
  type BearSeason,
} from '../../domain/county-harvest.js';
import { EMPTY_PROBE } from '../../domain/data-checks.js';
import { MAX_PREVIEW_CHANGES, type CellValue } from '../../domain/data-sources.js';
import { NotFoundError, ValidationError } from '../../domain/errors.js';
import { PdfSource } from '../../infra/pdf/pdf-source.js';
import { parseBearSummary } from '../../parser/bear-summary.js';
import { matchBearWmas } from '../area-harvest.js';
import { staffInputs } from './staff-loads.js';
import { defineSource, diffRows, sha256, type CheckResult, type DataSourceDeps } from './types.js';

/** DNR's page listing every harvest summary; its bear PDFs sit under `/harvest-summaries/bear/`. */
export const HARVEST_SUMMARIES_URL = 'https://georgiawildlife.com/harvest-summaries';

interface Row {
  label: string;
  cells: Record<string, CellValue>;
}

/** The stored copy, or null when the database holds no bear summary. */
async function storedSeed(deps: DataSourceDeps): Promise<BearHarvestSeed | null> {
  const text = await deps.stores.areaHarvest.storedSeed(BEAR_SOURCE_KEY);
  return text === null ? null : BearHarvestSeedSchema.parse(JSON.parse(text));
}

/**
 * Counties with bears in the load that lie outside the latest stored bear zones and the counties
 * bordering them: legal harvest happens only in the zones, so such a row is likely a typo or a
 * number put on the wrong row. Empty when no bear zone map or no county outlines are held.
 */
async function outsideBearRange(load: BearLoad, deps: DataSourceDeps): Promise<string[]> {
  const years = (await deps.stores.zoneMaps.list())
    .filter((m) => m.layer === BEAR_ZONE_LAYER)
    .map((m) => m.seasonStartYear);
  if (years.length === 0) return [];
  const map = (await deps.stores.zoneMaps.forSeason(Math.max(...years))).find((m) => m.layer === BEAR_ZONE_LAYER);
  const outlines = await deps.countyOutlines();
  if (!map || !outlines) return [];
  const neighbours = new Map(
    [...countyNeighbours(outlines)].map(([name, next]) => [countyKey(name), [...next].map(countyKey)]),
  );
  const near = new Set<string>();
  for (const zone of map.seed.zones) {
    for (const county of zone.counties) {
      near.add(countyKey(county));
      for (const next of neighbours.get(countyKey(county)) ?? []) near.add(next);
    }
  }
  return load.counties
    .filter((c) => (c.female ?? 0) + (c.male ?? 0) > 0 && !near.has(countyKey(c.county)))
    .map((c) => c.county);
}

const sexCells = (r: { female: number | null; male: number | null }): Record<string, CellValue> => ({
  Female: r.female,
  Male: r.male,
});

/** A season as preview rows: the PDF, each county and WMA, the subtotal rows, the zone years. */
function seasonRows(s: BearLoad | null, zones: BearLoad['zones']): Map<string, Row> {
  const rows = new Map<string, Row>();
  if (s) {
    rows.set('summary', { label: 'Summary', cells: { PDF: s.pdf, 'County table': s.county_table } });
    for (const c of s.counties) rows.set(`county:${countyKey(c.county)}`, { label: c.county, cells: sexCells(c) });
    rows.set('county-subtotal', { label: 'County subtotal (PDF)', cells: sexCells(s.county_subtotal) });
    for (const w of s.wmas) rows.set(`wma:${w.wma.toLowerCase()}`, { label: `WMA: ${w.wma}`, cells: sexCells(w) });
    rows.set('wma-subtotal', { label: 'WMA subtotal (PDF)', cells: sexCells(s.wma_subtotal) });
  }
  for (const z of zones ?? []) {
    rows.set(`zone:${String(z.season)}`, {
      label: `Zones ${String(z.season)}`,
      cells: { North: z.north, Central: z.central, South: z.south },
    });
  }
  return rows;
}

/** Whether every cell is typed, so the load can become a seed season. */
function complete(load: BearLoad): BearSeason | null {
  const parsed = BearSeasonSchema.safeParse(load);
  return parsed.success ? parsed.data : null;
}

/** "142 + 184" */
const pair = (female: number, male: number): string => `${String(female)} + ${String(male)}`;

/** Errors of a season's own figures: cells to type, subtotal rows that don't add up. */
function figureErrors(load: BearLoad): string[] {
  const errors: string[] = [];
  const untyped = (rows: readonly { name: string; female: number | null; male: number | null }[]): string[] =>
    rows.filter((r) => r.female === null || r.male === null).map((r) => r.name);
  const counties = untyped(load.counties.map((c) => ({ ...c, name: c.county })));
  const wmas = untyped(load.wmas.map((w) => ({ ...w, name: w.wma })));
  if (counties.length > 0) errors.push(`Type these counties from the PDF: ${counties.join(', ')}`);
  if (wmas.length > 0) errors.push(`Type these WMAs from the PDF: ${wmas.join(', ')}`);
  for (const [rows, total, what] of [
    [load.counties, load.county_subtotal, 'County'],
    [load.wmas, load.wma_subtotal, 'WMA'],
  ] as const) {
    if (total.female === null || total.male === null) {
      errors.push(`Type the ${what} SubTotal row from the PDF`);
      continue;
    }
    const female = rows.reduce((n, r) => n + (r.female ?? 0), 0);
    const male = rows.reduce((n, r) => n + (r.male ?? 0), 0);
    if (female !== total.female || male !== total.male) {
      errors.push(
        `${what} rows add up to ${pair(female, male)} (female + male), but the PDF’s ${what} SubTotal row says ${pair(total.female, total.male)}`,
      );
    }
  }
  return errors;
}

/**
 * The file a load's seed file starts from: the committed summaries, else the stored copy, else
 * nothing yet, with the seasons staff applied.
 */
async function baseFile(deps: DataSourceDeps): Promise<BearHarvestSeed | null> {
  const stored = await storedSeed(deps);
  const seasons = stored?.seasons.map((s) => s.season) ?? [];
  let base = (await deps.bearSeeds?.read()) ?? stored;
  for (const input of await staffInputs('bear', seasons, deps)) {
    const load = BearLoadSchema.parse(input);
    base = withSeason(base, load, typedSeason(load));
  }
  return base;
}

/** `base` with a season put in (and its chart's zones, unless a newer summary is held). */
function withSeason(base: BearHarvestSeed | null, load: BearLoad, season: BearSeason): BearHarvestSeed {
  const seasons = [...(base?.seasons ?? []).filter((s) => s.season !== season.season), season].sort(
    (a, b) => b.season - a.season,
  );
  const newest = Math.max(...(base?.seasons ?? []).map((s) => s.season), season.season);
  const chart = load.zones && load.zones.length > 0 && season.season >= newest ? load.zones : null;
  const zones = chart
    ? [...(base?.zones ?? []).filter((z) => !chart.some((c) => c.season === z.season)), ...chart]
        .filter((z) => z.season >= BEAR_ZONES_FROM)
        .sort((a, b) => a.season - b.season)
    : (base?.zones ?? []);
  return {
    format: BEAR_HARVEST_FORMAT,
    source: base?.source ?? { ...BEAR_SOURCE },
    zones_source: chart ? load.pdf : (base?.zones_source ?? load.pdf),
    zones,
    seasons,
  };
}

/** A typed season, refusing one with blank cells (the preview's errors say which). */
function typedSeason(load: BearLoad): BearSeason {
  const season = complete(load);
  if (!season) throw new ValidationError('This summary still has cells to type');
  return season;
}

/** Bear PDF links on DNR's Harvest Summaries page, made absolute, with the year in their name. */
export function bearPdfs(html: string, pageUrl: string): { url: string; year: number | null }[] {
  const found = new Map<string, number | null>();
  for (const match of html.matchAll(/href\s*=\s*["']([^"']+\.pdf)["']/gi)) {
    const href = match[1] ?? '';
    if (!/\/bear\//i.test(href)) continue;
    try {
      const url = new URL(href, pageUrl).toString().replace(/^http:/, 'https:');
      const year = /(20\d\d)/.exec(decodeURIComponent(url.split('/').pop() ?? ''))?.[1];
      found.set(url, year ? Number(year) : null);
    } catch {
      // Not a URL: skip it.
    }
  }
  return [...found].map(([url, year]) => ({ url, year })).sort((a, b) => (b.year ?? 0) - (a.year ?? 0));
}

export const bear = defineSource<BearLoad>({
  key: 'bear',
  name: 'Bear harvest summary',
  description:
    'DNR’s yearly North Georgia Black Bear Harvest Summary: legal harvest by county and WMA, and per bear zone (the bears-nearby line, the area page’s panel and the county map’s bear layer).',
  publisher: 'Georgia DNR',
  seasonal: true,
  inputSchema: BearLoadSchema,

  inputHash: (load) => {
    const s = BearLoadSchema.parse(load);
    return sha256(
      JSON.stringify({
        ...s,
        counties: [...s.counties].sort((a, b) => countyKey(a.county).localeCompare(countyKey(b.county))),
        wmas: [...s.wmas].sort((a, b) => a.wma.localeCompare(b.wma)),
        zones: s.zones ? [...s.zones].sort((a, b) => a.season - b.season) : null,
      }),
    );
  },

  canFetch: () => false,

  form: { formSourceUrl: (load) => load.pdf },

  upload: {
    extensions: ['pdf'],
    async parse(file, deps) {
      const url = file.fields.sourceUrl?.trim() ?? '';
      if (!/^https?:\/\//i.test(url)) throw new ValidationError('Give the link DNR published the PDF at');
      const pages = await (deps.readPdf?.(file.bytes) ?? PdfSource.load(file.bytes).then((pdf) => pdf.pages()));
      const read = parseBearSummary(pages);
      if (read.season === null || read.counties.length === 0) {
        throw new ValidationError(
          'This PDF has no “North Georgia Black Bear Harvest Summary” tables we can read: type it in the form instead',
        );
      }
      // DNR's spelling of a county ("Dekalb") becomes Georgia's ("DeKalb").
      const georgia = new Map((await deps.countyNames()).map((name) => [countyKey(name), name]));
      const input: BearLoad = {
        season: read.season,
        pdf: url,
        county_table: 'all',
        county_subtotal: read.countySubtotal,
        wma_subtotal: read.wmaSubtotal,
        counties: read.counties.map((c) => ({
          county: georgia.get(countyKey(c.name)) ?? c.name,
          female: c.female,
          male: c.male,
        })),
        wmas: read.wmas.map((w) => ({ wma: w.name, female: w.female, male: w.male })),
        ...(read.zones.length > 0 ? { zones: read.zones.filter((z) => z.season >= BEAR_ZONES_FROM) } : {}),
      };
      return { input, sourceUrl: url };
    },
  },

  check: {
    canCheck: () => true,
    // DNR posts the summary in the summer after the season; weekly June to October, else monthly.
    everyDays: (today) => (['06', '07', '08', '09', '10'].includes(today.slice(5, 7)) ? 7 : 30),
    async run(ctx): Promise<CheckResult<BearLoad>> {
      const previous = ctx.previous.page ?? EMPTY_PROBE;
      const page = await ctx.probes.page(HARVEST_SUMMARIES_URL, previous);
      if (page.notModified) {
        return {
          probes: { page: previous },
          changed: false,
          found: [],
          note: null,
          message: 'The page hasn’t changed',
        };
      }
      const pdfs = bearPdfs(page.body, HARVEST_SUMMARIES_URL);
      const probe = {
        ...EMPTY_PROBE,
        etag: page.etag,
        lastModified: page.lastModified,
        contentSha256: sha256(pdfs.map((p) => p.url).join('\n')),
      };
      if (pdfs.length === 0) {
        return {
          probes: { page: probe },
          changed: previous.contentSha256 !== probe.contentSha256,
          found: [],
          note: 'DNR’s Harvest Summaries page links no bear summary any more: look at the page',
          message: 'No bear summary on the page',
        };
      }
      const held = (await storedSeed(ctx.deps))?.seasons ?? [];
      const newest = Math.max(0, ...held.map((s) => s.season));
      const heldPdfs = new Set(held.map((s) => s.pdf));
      const fresh = pdfs.filter((p) => p.year !== null && p.year > newest && !heldPdfs.has(p.url));
      if (fresh.length === 0) {
        return {
          probes: { page: probe },
          changed: false,
          found: [],
          note: null,
          message: 'The summary we hold is the latest',
        };
      }
      return {
        probes: { page: probe },
        changed: true,
        found: [],
        note: `DNR posted a bear harvest summary we don’t hold: ${fresh.map((p) => p.url).join(', ')}. Download it and upload it here.`,
        message: 'A new bear summary',
      };
    },
  },

  async expected(deps, today) {
    // The fall season's summary usually appears by September of the next year.
    const year = Number(today.slice(0, 4));
    if (today.slice(5) < '10-01') return null;
    const held = (await storedSeed(deps))?.seasons.map((s) => s.season) ?? [];
    const due = year - 1;
    return held.includes(due) ? null : `DNR’s ${String(due)} bear harvest summary usually appears by September`;
  },

  async preview(load, season, deps) {
    const stored = await storedSeed(deps);
    const errors: string[] = [];
    if (season !== load.season) {
      errors.push(`The summary is for ${String(load.season)}, but the load is for ${String(season)}`);
    }
    errors.push(...figureErrors(load));
    const georgia = await deps.countyNames();
    if (georgia.length > 0) {
      const known = new Set(georgia.map(countyKey));
      const unknown = load.counties.filter((c) => !known.has(countyKey(c.county))).map((c) => c.county);
      if (unknown.length > 0) errors.push(`Not Georgia counties: ${unknown.join(', ')}`);
    }

    const warnings: string[] = [];
    if (load.zones === undefined || load.zones.length === 0) {
      warnings.push('No zone chart in this load: the zone totals stay as they are');
    } else if (stored && Math.max(...stored.seasons.map((s) => s.season)) > load.season) {
      warnings.push('A newer summary is held, so this older one’s zone chart is kept out');
    }
    if (load.county_table === 'outside-wmas') {
      warnings.push('Its county table leaves out bears taken on WMAs, so its counties aren’t used for county levels');
    }
    const far = await outsideBearRange(load, deps);
    if (far.length > 0) {
      warnings.push(`Bears in counties away from the bear zones (a typo, or the wrong row?): ${far.join(', ')}`);
    }
    const { unmatched, loose } = await matchBearWmas(deps.stores, { seasons: [{ wmas: load.wmas }] }, deps.profile);

    const old = stored?.seasons.find((s) => s.season === load.season) ?? null;
    const oldZones = stored?.zones.filter((z) => load.zones?.some((n) => n.season === z.season));
    const diff = diffRows(seasonRows(old, oldZones), seasonRows(load, load.zones), MAX_PREVIEW_CHANGES);
    const counted = (rows: readonly { female: number | null; male: number | null }[]): number =>
      rows.reduce((n, r) => n + (r.female ?? 0) + (r.male ?? 0), 0);
    const countyBears = counted(load.counties);
    const wmaBears = counted(load.wmas);
    return {
      ...diff,
      facts: [
        { label: 'Counties', value: load.counties.length },
        { label: 'WMAs', value: load.wmas.length },
        { label: 'Legal harvest (counties)', value: countyBears },
        {
          label: 'On WMAs',
          value: countyBears > 0 ? `${String(Math.round((wmaBears / countyBears) * 1000) / 10)}%` : '—',
        },
        { label: 'Zone chart years', value: load.zones?.length ?? 0 },
      ],
      notMatched: unmatched,
      looseMatches: loose,
      errors,
      warnings,
    };
  },

  async apply(load, _season, deps) {
    // Nothing stored yet: start from the committed file's header (its source note), not its seasons.
    const committed = await deps.bearSeeds?.read();
    const base = (await storedSeed(deps)) ?? (committed ? { ...committed, zones: [], seasons: [] } : null);
    const seed = BearHarvestSeedSchema.parse(withSeason(base, load, typedSeason(load)));
    const { lands } = await matchBearWmas(deps.stores, seed, deps.profile);
    await deps.stores.areaHarvest.replaceBear(seed, lands);
  },

  async storedSeasons(deps) {
    return ((await storedSeed(deps))?.seasons.map((s) => s.season) ?? []).sort((a, b) => a - b);
  },

  async hasData(season, deps) {
    return season !== null && ((await storedSeed(deps))?.seasons.some((s) => s.season === season) ?? false);
  },

  async seeds(deps) {
    const seed = await deps.bearSeeds?.read();
    if (!seed) return [];
    const newest = Math.max(...seed.seasons.map((s) => s.season));
    // Oldest first; the newest season carries the file's zone chart.
    return [...seed.seasons]
      .sort((a, b) => a.season - b.season)
      .map((s) => ({
        season: s.season,
        input: s.season === newest ? { ...s, zones: seed.zones } : s,
        sourceUrl: s.pdf,
      }));
  },

  async seedFile(load, _season, _meta, deps) {
    if (!deps.bearSeeds) throw new NotFoundError('Seed files are not available on this server');
    return deps.bearSeeds.text(BearHarvestSeedSchema.parse(withSeason(await baseFile(deps), load, typedSeason(load))));
  },
});
