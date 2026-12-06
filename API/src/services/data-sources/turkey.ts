/**
 * Georgia DNR's Game Check turkey figures: per spring, every county's gobblers, every WMA row and
 * that summer's brood survey (three ArcGIS layers, `infra/harvest/turkey-arcgis.ts`). Loaded per hunt
 * year (spring 2026 belongs to 2025); committed as `seed/turkey-spring-YYYY.json`. A spring still
 * running (Game Check fills in until the season ends) can be previewed but not applied: the county
 * levels are five-spring averages, and a part-spring would pull them down.
 */
import { TURKEY_BROOD_URL, TURKEY_HARVEST_URL } from '../../config/defaults.js';
import { countyKey } from '../../domain/county-graph.js';
import {
  PHYSIO_REGIONS,
  springOver,
  turkeyWmaName,
  TurkeySpringSchema,
  type TurkeySpring,
} from '../../domain/county-harvest.js';
import { EMPTY_PROBE, type GroupFigures, type ProbeState } from '../../domain/data-checks.js';
import { MAX_PREVIEW_CHANGES, type CellValue, type LoadPreview } from '../../domain/data-sources.js';
import { NotFoundError } from '../../domain/errors.js';
import { georgiaToday } from '../../lib/georgia-today.js';
import { importTurkeySpring, matchTurkeyWmas } from '../area-harvest.js';
import { seasonLabel } from '../harvest-stats.js';
import { defineSource, diffRows, sha256, type DataSourceDeps } from './types.js';

/** A county's gobblers moving more than this many times from last spring is worth a look. */
const BIG_MOVE = 3;
/** …when either spring has at least this many (small counties swing a lot). */
const BIG_MOVE_MIN = 10;
/** Requests one spring's download makes (county, WMA and brood layers; one page each). */
const SPRING_REQUESTS = 3;
/** The month (August) by which a spring's final figures are usually out. */
const EXPECTED_BY_MONTH = 8;

const COUNTY_LAYER = `${TURKEY_HARVEST_URL}/0`;
const WMA_LAYER = `${TURKEY_HARVEST_URL}/1`;

export const turkey = defineSource<TurkeySpring>({
  key: 'turkey',
  name: 'Turkey harvest (Game Check)',
  description:
    'Gobblers reported per county and per WMA each spring, and the summer brood survey (turkey harvest around areas).',
  publisher: 'Georgia DNR',
  seasonal: true,
  seasonUnit: 'spring',
  inputSchema: TurkeySpringSchema,

  // What DNR reported, not when we asked.
  inputHash: ({ fetched_at: _fetchedAt, ...spring }) => sha256(JSON.stringify(spring)),

  canFetch: (deps) => deps.turkeySource !== null,

  async fetch(season, deps) {
    const spring = seasonOf(season) + 1;
    if (!deps.turkeySource) throw new NotFoundError('Turkey fetches are turned off on this server');
    const input = await deps.turkeySource.fetchSpring(spring);
    return {
      input,
      sourceUrl: input.source.url,
      files: [{ bytes: new TextEncoder().encode(JSON.stringify(input)), ext: 'json' }],
    };
  },

  check: {
    canCheck: (deps) => deps.turkeySource !== null,
    // Weekly June to October (final springs, then the summer brood survey); monthly otherwise.
    everyDays: (today) => (WEEKLY_MONTHS.has(Number(today.slice(5, 7))) ? 7 : 30),
    async run(ctx) {
      const { turkeySource } = ctx.deps;
      if (!turkeySource) throw new NotFoundError('Turkey fetches are turned off on this server');
      const layers = { counties: COUNTY_LAYER, wmas: WMA_LAYER, brood: TURKEY_BROOD_URL } as const;
      const probes: Record<string, ProbeState> = {};
      let moved = false;
      for (const [name, url] of Object.entries(layers)) {
        const edited = await ctx.probes.layerEdited(url);
        probes[name] = { ...EMPTY_PROBE, dataLastEdit: edited };
        if (edited === null || edited !== ctx.previous[name]?.dataLastEdit) moved = true;
      }
      if (!moved) return { probes, changed: false, found: [], note: null, message: 'No layer changed' };

      const figures = {
        counties: await ctx.probes.groupFigures(COUNTY_LAYER, 'Year', ['Gobblers']),
        wmas: await ctx.probes.groupFigures(WMA_LAYER, 'SeasonYear', ['Gobblers']),
        brood: await ctx.probes.groupFigures(TURKEY_BROOD_URL, 'survey_year', ['SUM_hen_total', 'SUM_NumPoults']),
      };
      const today = georgiaToday(ctx.now);
      const held = await ctx.deps.stores.areaHarvest.turkeySeasons();
      const newest = held.length === 0 ? 0 : Math.max(...held) + 1;
      const found = [];
      for (const spring of [...figures.counties.keys()].map(Number).sort((a, b) => a - b)) {
        // Springs we hold, and newer ones once over; never older history we chose not to load.
        if (!Number.isInteger(spring) || !springOver(spring, today)) continue;
        if (!held.includes(spring - 1) && spring <= newest) continue;
        const current = await ctx.deps.stores.dataLoads.current('turkey', spring - 1);
        const stored = TurkeySpringSchema.safeParse(current?.input);
        const key = String(spring);
        if (
          stored.success &&
          sameFigures(figures.counties.get(key), countyFigures(stored.data)) &&
          sameFigures(figures.wmas.get(key), wmaFigures(stored.data)) &&
          sameFigures(figures.brood.get(key), broodFigures(stored.data))
        ) {
          continue;
        }
        for (let i = 0; i < SPRING_REQUESTS; i++) ctx.spend();
        const input = await turkeySource.fetchSpring(spring);
        found.push({
          season: spring - 1,
          fetched: {
            input,
            sourceUrl: input.source.url,
            files: [{ bytes: new TextEncoder().encode(JSON.stringify(input)), ext: 'json' }],
          },
        });
      }
      return {
        probes,
        changed: true,
        found,
        note: null,
        message:
          found.length === 0
            ? 'The layers changed; no finished spring’s figures did'
            : `Figures changed for spring ${found.map((f) => String(f.season + 1)).join(', ')}`,
      };
    },
  },

  async expected(deps, today) {
    const year = Number(today.slice(0, 4));
    const due = Number(today.slice(5, 7)) >= EXPECTED_BY_MONTH ? year : year - 1;
    const held = await deps.stores.areaHarvest.turkeySeasons();
    if (held.length === 0 || Math.max(...held) + 1 >= due) return null;
    return `Spring ${String(due)}’s final figures usually appear by July`;
  },

  async preview(input, season, deps) {
    const year = seasonOf(season);
    const errors: string[] = [];
    const warnings: string[] = [];
    if (input.season !== year) {
      errors.push(
        `This is spring ${String(input.spring)}, which belongs to ${seasonLabel(input.season)}, not ${seasonLabel(year)}`,
      );
    }
    if (!springOver(input.spring, georgiaToday())) {
      errors.push(
        `Spring ${String(input.spring)} is still running: Game Check fills in until the season ends. Fetch it again from June 1.`,
      );
    }
    if (input.counties.length === 0) errors.push(`No county figures for spring ${String(input.spring)}`);
    const georgia = await deps.countyNames();
    const known = new Set(
      (georgia.length > 0 ? georgia : (await deps.stores.lookups.list('county')).map((c) => c.name)).map(countyKey),
    );
    for (const c of input.counties) {
      if (!known.has(countyKey(c.county))) errors.push(`${c.county} isn't one of our Georgia counties`);
    }

    const matches = await matchTurkeyWmas(deps.stores, input, deps.profile);
    const landNames = new Map((await deps.stores.publicLands.listDetailed()).map((l) => [l.id, l.name]));
    const current = await storedSpring(deps, year);
    const before = current
      ? rows(current, (await matchTurkeyWmas(deps.stores, current, deps.profile)).lands, landNames)
      : new Map();
    const diff = diffRows(before, rows(input, matches.lands, landNames), MAX_PREVIEW_CHANGES);

    const last = await storedSpring(deps, year - 1);
    if (last) {
      const lastByCounty = new Map(last.counties.map((c) => [countyKey(c.county), c.gobblers]));
      for (const c of input.counties) {
        const was = lastByCounty.get(countyKey(c.county));
        if (was === undefined || Math.max(was, c.gobblers) < BIG_MOVE_MIN) continue;
        if (c.gobblers > was * BIG_MOVE || was > c.gobblers * BIG_MOVE) {
          warnings.push(`${c.county}: ${String(c.gobblers)} gobblers, ${String(was)} last spring`);
        }
      }
    }
    if (input.brood.length === 0) {
      warnings.push(
        `No brood survey for summer ${String(input.spring)} yet (DNR publishes it in the fall): fetch the spring again then`,
      );
    }
    if (matches.unmatched.length > 0) {
      warnings.push(
        `${String(matches.unmatched.length)} WMA names matched none of our places; their rows won’t be stored`,
      );
    }

    const preview: LoadPreview = {
      ...diff,
      facts: [
        { label: 'Spring', value: input.spring },
        { label: 'Gobblers reported', value: input.counties.reduce((n, c) => n + c.gobblers, 0) },
        { label: 'Counties', value: input.counties.length },
        { label: 'WMA rows', value: input.wmas.length },
        { label: 'WMA names matched to our places', value: matches.lands.size },
        { label: 'Brood survey regions', value: input.brood.length },
        ...(matches.ignored.length > 0
          ? [{ label: 'WMA names ignored by staff aliases', value: matches.ignored.length }]
          : []),
      ],
      notMatched: matches.unmatched,
      looseMatches: matches.loose,
      errors,
      warnings,
    };
    return preview;
  },

  async apply(input, _season, deps) {
    await importTurkeySpring(deps.stores, input, deps.profile);
  },

  storedSeasons: (deps) => deps.stores.areaHarvest.turkeySeasons(),

  async hasData(season, deps) {
    return (await deps.stores.areaHarvest.turkeySeasons()).includes(seasonOf(season));
  },

  async seeds(deps) {
    const files = deps.turkeySeeds;
    if (!files) return [];
    const entries = [];
    for (const spring of await files.springs()) {
      const input = await files.read(spring);
      entries.push({ season: input.season, input, sourceUrl: input.source.url });
    }
    return entries;
  },

  seedFile(input, _season, _meta, deps: DataSourceDeps) {
    if (!deps.turkeySeeds) throw new NotFoundError('Seed files are not available on this server');
    return deps.turkeySeeds.text(input);
  },
});

const WEEKLY_MONTHS: ReadonlySet<number> = new Set([6, 7, 8, 9, 10]);

function seasonOf(season: number | null): number {
  if (season === null) throw new NotFoundError('Turkey figures are loaded one spring at a time');
  return season;
}

/** The applied spring of a hunt year (null: none). */
async function storedSpring(deps: DataSourceDeps, season: number): Promise<TurkeySpring | null> {
  const parsed = TurkeySpringSchema.safeParse((await deps.stores.dataLoads.current('turkey', season))?.input);
  return parsed.success ? parsed.data : null;
}

interface Row {
  label: string;
  cells: Record<string, CellValue>;
}

/** Counties, WMA rows and brood regions, keyed so a spring can be compared with the stored one. */
function rows(
  spring: TurkeySpring,
  lands: ReadonlyMap<string, number>,
  landNames: ReadonlyMap<number, string>,
): Map<string, Row> {
  const out = new Map<string, Row>();
  for (const c of spring.counties) {
    out.set(`county:${countyKey(c.county)}`, {
      label: `${c.county} County`,
      cells: { Gobblers: c.gobblers, Region: c.physio_region === null ? null : PHYSIO_REGIONS[c.physio_region] },
    });
  }
  for (const w of spring.wmas) {
    const name = turkeyWmaName(w);
    const landId = lands.get(name);
    out.set(`wma:${name}`, {
      label: name,
      cells: {
        Gobblers: w.gobblers,
        'Area (sq mi)': w.area_sq_mi,
        'Our place': landId === undefined ? null : (landNames.get(landId) ?? null),
      },
    });
  }
  for (const b of spring.brood) {
    out.set(`brood:${b.region}`, {
      label: `Brood survey: ${PHYSIO_REGIONS[b.region]}`,
      cells: { Hens: b.hens, Poults: b.poults },
    });
  }
  return out;
}

function countyFigures(spring: TurkeySpring): GroupFigures {
  return { count: spring.counties.length, sums: { Gobblers: spring.counties.reduce((n, c) => n + c.gobblers, 0) } };
}

function wmaFigures(spring: TurkeySpring): GroupFigures {
  return { count: spring.wmas.length, sums: { Gobblers: spring.wmas.reduce((n, w) => n + w.gobblers, 0) } };
}

function broodFigures(spring: TurkeySpring): GroupFigures {
  return {
    count: spring.brood.length,
    sums: {
      SUM_hen_total: spring.brood.reduce((n, b) => n + b.hens, 0),
      SUM_NumPoults: spring.brood.reduce((n, b) => n + b.poults, 0),
    },
  };
}

/** Same rows and sums (a layer without the group counts as none; sums within rounding). */
function sameFigures(layer: GroupFigures | undefined, stored: GroupFigures): boolean {
  const live = layer ?? { count: 0, sums: {} };
  if (live.count !== stored.count) return false;
  return Object.entries(stored.sums).every(
    ([field, sum]) => Math.abs((live.sums[field] ?? 0) - sum) <= live.count * 0.5,
  );
}
