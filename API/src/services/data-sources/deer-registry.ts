/**
 * The Georgia Deer Registry (`deer-registry`): every officially scored buck Georgia DNR lists, with
 * its county, score, record type, method and year. It feeds the county records shown beside an area
 * (the higher of the trophy list's and the registry's) and the calculated estimate (registry bucks
 * per 100 sq mi). Read from DNR's list (an HTML table answered to a form POST), once a month.
 *
 * **Hunters' names are dropped while the page is read** (`parseRegistryHtml`): they are never stored,
 * logged, previewed or archived. The archive keeps the cleaned rows, not the page.
 */
import {
  DEER_REGISTRY_FORMAT,
  DeerRegistrySeedSchema,
  parseMethod,
  parseScore,
  scoreText,
  type DeerRegistrySeed,
  type RegistryBuck,
  type RegistryRule,
} from '../../domain/antlers.js';
import { countyKey } from '../../domain/county-graph.js';
import { EMPTY_PROBE } from '../../domain/data-checks.js';
import { MAX_PREVIEW_CHANGES, type CellValue } from '../../domain/data-sources.js';
import { NotFoundError, UpstreamError, ValidationError } from '../../domain/errors.js';
import type { SourceProbes } from '../../domain/data-checks.js';
import { refreshAntlerEstimates } from '../antlers.js';
import { mainText } from './cwd-page.js';
import { defineSource, diffRows, sha256, type CheckResult, type DataSourceDeps, type Fetched } from './types.js';

/** What reading the registry's page found. */
export interface RegistryRead {
  readonly rows: RegistryBuck[];
  /** Rows repeated word for word (names included), dropped. */
  readonly repeats: number;
  /** Rows whose score couldn't be read, dropped. */
  readonly unreadable: number;
}

const COLUMNS = { type: 'record type', score: 'score', county: 'county', method: 'kill method', year: 'year' } as const;

/**
 * The registry's rows from its list page. The first column (the hunter or owner) is only used, in
 * memory, to find rows repeated word for word, and is never returned. A changed column layout
 * throws a `ValidationError`.
 */
export function parseRegistryHtml(html: string, rule: RegistryRule, thisYear: number): RegistryRead {
  const rows = [...html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map((m) =>
    [...(m[1] ?? '').matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((c) => mainText(c[1] ?? '')),
  );
  const headerAt = rows.findIndex((cells) => {
    const lower = cells.map((c) => c.toLowerCase());
    return Object.values(COLUMNS).every((name) => lower.includes(name));
  });
  if (headerAt < 0) throw new ValidationError('The Deer Registry’s columns changed; it can’t be read');
  const header = (rows[headerAt] ?? []).map((c) => c.toLowerCase());
  const col = {
    type: header.indexOf(COLUMNS.type),
    score: header.indexOf(COLUMNS.score),
    county: header.indexOf(COLUMNS.county),
    method: header.indexOf(COLUMNS.method),
    year: header.indexOf(COLUMNS.year),
  };

  const seen = new Set<string>();
  const out: RegistryBuck[] = [];
  let repeats = 0;
  let unreadable = 0;
  for (const cells of rows.slice(headerAt + 1)) {
    if (cells.length !== header.length) continue;
    // Repeats are found on the whole row, name included; only the hash is kept, and only here.
    const key = sha256(cells.join('\u001f'));
    if (seen.has(key)) {
      repeats++;
      continue;
    }
    seen.add(key);
    const score = parseScore(cells[col.score] ?? '');
    if (!score || score.estimate) {
      unreadable++;
      continue;
    }
    const type = (cells[col.type] ?? '').toLowerCase();
    const county = (cells[col.county] ?? '').trim();
    const year = Number(cells[col.year] ?? '');
    out.push({
      county: rule.countyAliases[county.toLowerCase()] ?? county,
      score_eighths: score.eighths,
      non_typical: type.startsWith('non') ? true : type.startsWith('typ') ? false : null,
      method: parseMethod(cells[col.method] ?? ''),
      year: Number.isInteger(year) && year >= 1900 && year <= thisYear ? year : null,
    });
  }
  return { rows: out, repeats, unreadable };
}

/** Fetches and reads the registry's list through the given probes (metered in a check run). */
export async function readRegistry(
  probes: SourceProbes,
  rule: RegistryRule,
  now: Date,
): Promise<{ readonly input: DeerRegistrySeed; readonly read: RegistryRead }> {
  if (!probes.postForm) throw new UpstreamError('This server can’t send form requests');
  const html = await probes.postForm(rule.listUrl, rule.listForm);
  const read = parseRegistryHtml(html, rule, now.getUTCFullYear());
  if (read.rows.length === 0) throw new ValidationError('The Deer Registry answered with no rows');
  return {
    input: {
      format: DEER_REGISTRY_FORMAT,
      source: { name: 'Georgia Deer Registry', url: rule.pageUrl },
      rows: read.rows,
    },
    read,
  };
}

function fetched(input: DeerRegistrySeed): Fetched<DeerRegistrySeed> {
  // The archive keeps the cleaned rows (no names), never the page.
  return {
    input,
    sourceUrl: input.source.url,
    files: [{ bytes: new TextEncoder().encode(`${JSON.stringify(input)}\n`), ext: 'json' }],
  };
}

const rowKey = (r: RegistryBuck): string =>
  [countyKey(r.county), r.score_eighths, r.non_typical, r.method, r.year].join('|');

export const deerRegistry = defineSource<DeerRegistrySeed>({
  key: 'deer-registry',
  name: 'Georgia Deer Registry',
  description:
    'Every officially scored buck by county (county records beside each area, and the app’s estimates for areas without a scored buck).',
  publisher: 'Georgia DNR',
  seasonal: false,
  inputSchema: DeerRegistrySeedSchema,

  inputHash: (seed) => sha256(JSON.stringify({ source: seed.source, rows: seed.rows.map(rowKey).sort() })),

  canFetch: (deps) => deps.probes?.postForm !== undefined,

  async fetch(_season, deps) {
    if (!deps.probes) throw new UpstreamError('This server doesn’t check sources (DATA_CHECKS is off)');
    return fetched((await readRegistry(deps.probes, deps.profile.trophy.registry, new Date())).input);
  },

  check: {
    canCheck: (deps) => deps.probes?.postForm !== undefined,
    // Its newest entries are years old: once a month is plenty.
    everyDays: () => 30,
    async run(ctx): Promise<CheckResult<DeerRegistrySeed>> {
      const { input } = await readRegistry(ctx.probes, ctx.deps.profile.trophy.registry, ctx.now);
      const hash = deerRegistry.inputHash(input);
      const probe = { ...EMPTY_PROBE, contentSha256: hash };
      const current = await ctx.deps.stores.dataLoads.current('deer-registry', null);
      if (current?.inputSha256 === hash) {
        return { probes: { list: probe }, changed: false, found: [], note: null, message: 'No change in the registry' };
      }
      return {
        probes: { list: probe },
        changed: true,
        found: [{ season: null, fetched: fetched(input) }],
        note: null,
        message: `The registry lists ${String(input.rows.length)} bucks`,
      };
    },
  },

  async preview(input, _season, deps) {
    const rule = deps.profile.trophy.registry;
    const georgia = await deps.countyNames();
    const names = georgia.length > 0 ? georgia : (await deps.stores.lookups.list('county')).map((c) => c.name);
    const known = new Set(names.map(countyKey));
    const kept = input.rows.filter((r) => known.has(countyKey(r.county)));
    const skipped = new Map<string, number>();
    for (const r of input.rows) {
      if (!known.has(countyKey(r.county)))
        skipped.set(r.county || '(blank)', (skipped.get(r.county || '(blank)') ?? 0) + 1);
    }

    const errors: string[] = [];
    const held = await deps.stores.antlers.registrySize();
    if (held > 0 && kept.length < held * rule.minShare) {
      errors.push(
        `Only ${String(kept.length)} rows, against ${String(held)} held now: a short or misread page (fewer than ${String(Math.round(rule.minShare * 100))}%)`,
      );
    }
    const warnings: string[] = [];
    if (skipped.size > 0) {
      warnings.push(
        `${String(input.rows.length - kept.length)} rows name no Georgia county and are skipped: ${[...skipped]
          .map(([county, n]) => (n > 1 ? `${county} ×${String(n)}` : county))
          .join(', ')}`,
      );
    }

    const before = await deps.stores.antlers.registryByCounty();
    const after = new Map<string, { count: number; best: number }>();
    for (const r of kept) {
      const seen = after.get(r.county);
      if (!seen) after.set(r.county, { count: 1, best: r.score_eighths });
      else {
        seen.count++;
        seen.best = Math.max(seen.best, r.score_eighths);
      }
    }
    const cells = (count: number, best: number): Record<string, CellValue> => ({
      Bucks: count,
      'Best buck': `${scoreText(best)}″`,
    });
    const diff = diffRows(
      new Map(
        [...before].map(([county, r]) => [
          countyKey(county),
          { label: `${county} County`, cells: cells(r.count, r.best.score_eighths) },
        ]),
      ),
      new Map(
        [...after].map(([county, r]) => [
          countyKey(county),
          { label: `${county} County`, cells: cells(r.count, r.best) },
        ]),
      ),
      MAX_PREVIEW_CHANGES,
    );
    const years = kept.flatMap((r) => (r.year === null ? [] : [r.year]));
    return {
      ...diff,
      facts: [
        { label: 'Bucks', value: kept.length },
        { label: 'Counties', value: after.size },
        { label: 'Non-typical', value: kept.filter((r) => r.non_typical === true).length },
        { label: 'Newest entry', value: years.length > 0 ? Math.max(...years) : '—' },
      ],
      notMatched: [],
      looseMatches: [],
      errors,
      warnings,
    };
  },

  async apply(input, _season, deps) {
    await deps.stores.antlers.replaceRegistry(input.rows);
    deps.logger.info('computed antler estimates', await refreshAntlerEstimates(deps.stores, deps.profile));
  },

  storedSeasons: () => Promise.resolve([]),

  async hasData(_season, deps) {
    return (await deps.stores.antlers.registrySize()) > 0;
  },

  async seeds(deps: DataSourceDeps) {
    const seed = await deps.deerRegistrySeeds?.read();
    return seed ? [{ season: null, input: seed, sourceUrl: seed.source.url }] : [];
  },

  seedFile(input, _season, _meta, deps) {
    if (!deps.deerRegistrySeeds) throw new NotFoundError('Seed files are not available on this server');
    return deps.deerRegistrySeeds.text(input);
  },
});
