/**
 * Georgia DNR's Chronic Wasting Disease Management Area: the counties under its deer rules
 * (georgiawildlife.com/CWD). A short list a person keeps, so staff type it in the admin area (a form
 * started from the applied list); committed as `seed/county-notices.json`. The preview names the
 * public lands in each county and how many deer hunts gain or lose the notice. The daily check reads
 * DNR's page (conditional GET, main text hashed) and stages the counties it names as a suggestion.
 */
import { z } from 'zod';
import { countyKey } from '../../domain/county-graph.js';
import { MAX_PREVIEW_CHANGES, type CellValue } from '../../domain/data-sources.js';
import { NotFoundError } from '../../domain/errors.js';
import { CountyNoticeSetSchema, NOTICES_FORMAT, noticesByKind, type CountyNotice } from '../../domain/notices.js';
import type { StoredHunt } from '../../domain/stores.js';
import { CWD_PAGE_URL } from '../../config/defaults.js';
import { EMPTY_PROBE } from '../../domain/data-checks.js';
import { georgiaToday } from '../../lib/georgia-today.js';
import { seasonLabel } from '../harvest-stats.js';
import { huntNotices } from '../notices.js';
import { cmaCounties, mainText } from './cwd-page.js';
import { defineSource, diffRows, sha256, type DataSourceDeps } from './types.js';

export const CwdInputSchema = CountyNoticeSetSchema.extend({ kind: z.literal('cwd') }).superRefine((set, ctx) => {
  const seen = new Set<string>();
  for (const c of set.counties) {
    const key = countyKey(c.county);
    if (seen.has(key)) ctx.addIssue({ code: 'custom', message: `${c.county} is listed twice` });
    seen.add(key);
  }
});
export type CwdInput = z.infer<typeof CwdInputSchema>;

/** More counties added at once than this is worth a second look (a typo, the wrong list). */
const MANY_ADDED = 5;

export const cwd = defineSource<CwdInput>({
  key: 'cwd',
  name: 'CWD Management Area',
  description: 'Counties under the chronic wasting disease deer rules (the CWD notice on deer hunts and areas).',
  publisher: 'Georgia DNR',
  seasonal: false,
  inputSchema: CwdInputSchema,

  inputHash: (input) =>
    sha256(
      JSON.stringify({
        name: input.name,
        source_url: input.source_url,
        as_of: input.as_of,
        counties: input.counties
          .map((c) => ({ county: countyKey(c.county), since: c.since }))
          .sort((a, b) => a.county.localeCompare(b.county)),
      }),
    ),

  canFetch: () => false,

  form: { formSourceUrl: (input) => input.source_url },

  check: {
    canCheck: () => true,
    // Weekly; daily October to January, when DNR has announced new counties after the season's samples.
    everyDays: (today) => (DAILY_MONTHS.has(Number(today.slice(5, 7))) ? 1 : 7),
    async run(ctx) {
      const current = await appliedList(ctx.deps);
      // Always DNR's own page, never the link typed in the list: the server fetches it and keeps the response.
      const url = CWD_PAGE_URL;
      const previous = ctx.previous.page ?? EMPTY_PROBE;
      const page = await ctx.probes.page(url, previous);
      if (page.notModified) {
        return {
          probes: { page: previous },
          changed: false,
          found: [],
          note: null,
          message: 'The page hasn’t changed',
        };
      }
      const text = mainText(page.body);
      const probe = { ...EMPTY_PROBE, etag: page.etag, lastModified: page.lastModified, contentSha256: sha256(text) };
      if (probe.contentSha256 === previous.contentSha256) {
        return {
          probes: { page: probe },
          changed: false,
          found: [],
          note: null,
          message: 'The page’s text hasn’t changed',
        };
      }
      const listed = cmaCounties(text, await georgiaCounties(ctx.deps));
      if (listed.length === 0) {
        return {
          probes: { page: probe },
          changed: true,
          found: [],
          note: 'DNR’s CWD page changed, but no county list could be read from it: check it and edit the list by hand',
          message: 'The page changed; no county list could be read from it',
        };
      }
      const since = new Map((current?.counties ?? []).map((c) => [countyKey(c.county), c.since]));
      const before = new Set(since.keys());
      const same = listed.length === before.size && listed.every((c) => before.has(countyKey(c)));
      if (same) {
        return {
          probes: { page: probe },
          changed: true,
          found: [],
          note: null,
          message: 'The page changed; it lists the same counties',
        };
      }
      const input: CwdInput = {
        kind: 'cwd',
        name: current?.name ?? 'Chronic Wasting Disease Management Area',
        source_url: url,
        as_of: georgiaToday(ctx.now),
        counties: listed.map((county) => ({ county, since: since.get(countyKey(county)) ?? null })),
      };
      return {
        probes: { page: probe },
        changed: true,
        found: [
          {
            season: null,
            fetched: { input, sourceUrl: url, files: [{ bytes: new TextEncoder().encode(page.body), ext: 'html' }] },
          },
        ],
        note: null,
        message: `The page lists ${listed.join(', ')}`,
      };
    },
  },

  async preview(input, _season, deps) {
    const names = await georgiaCounties(deps);
    const known = new Map(names.map((name) => [countyKey(name), name]));
    const stored = noticesByKind(await deps.stores.notices.list()).get('cwd') ?? [];
    const lands = await deps.stores.publicLands.list();
    const landsIn = (county: string): string[] =>
      lands
        .filter((l) => l.counties.some((c) => countyKey(c) === countyKey(county)))
        .map((l) => l.name)
        .sort((a, b) => a.localeCompare(b));

    const errors: string[] = [];
    const after: CountyNotice[] = [];
    for (const c of input.counties) {
      const name = known.get(countyKey(c.county));
      if (name === undefined) errors.push(`${c.county} isn't one of our Georgia counties`);
      else after.push({ kind: 'cwd', county: name, since: c.since, sourceUrl: input.source_url });
    }

    const rows = (list: readonly CountyNotice[]): Map<string, { label: string; cells: Record<string, CellValue> }> =>
      new Map(
        list.map((n) => {
          const here = landsIn(n.county);
          return [
            countyKey(n.county),
            {
              label: n.county,
              cells: {
                County: n.county,
                Since: n.since,
                'Public lands': here.length === 0 ? null : here.join(', '),
              },
            },
          ];
        }),
      );
    const diff = diffRows(rows(stored), rows(after), MAX_PREVIEW_CHANGES);

    const facts: { label: string; value: number }[] = [
      { label: 'Counties', value: after.length },
      { label: 'Public lands in them', value: new Set(after.flatMap((n) => landsIn(n.county))).size },
    ];
    const season = Math.max(0, ...(await deps.stores.hunts.seasons()));
    if (season > 0) {
      const { gaining, losing } = await deerHuntsChanging(deps, season, stored, after);
      facts.push(
        { label: `Deer hunts gaining the notice (${seasonLabel(season)})`, value: gaining },
        { label: 'Deer hunts losing it', value: losing },
      );
    }

    const warnings: string[] = [];
    if (diff.counts.added > MANY_ADDED) {
      warnings.push(`${String(diff.counts.added)} counties added at once: check them against DNR's page`);
    }
    const storedUrl = stored[0]?.sourceUrl;
    if (storedUrl !== undefined && storedUrl !== input.source_url) {
      warnings.push(`The DNR page link changes from ${storedUrl}`);
    }
    if (after.length === 0 && errors.length === 0) errors.push('The list has no counties');

    return { ...diff, facts, notMatched: [], looseMatches: [], errors, warnings };
  },

  async apply(input, _season, deps) {
    await deps.stores.notices.replace(input);
  },

  storedSeasons: () => Promise.resolve([]),

  async hasData(_season, deps) {
    return noticesByKind(await deps.stores.notices.list()).has('cwd');
  },

  async seeds(deps) {
    const seed = await deps.noticeSeeds?.read();
    const set = new Map(seed?.notices.map((n) => [n.kind, n])).get('cwd');
    return set ? [{ season: null, input: { ...set, kind: 'cwd' as const }, sourceUrl: set.source_url }] : [];
  },

  seedFile(input, _season, _meta, deps: DataSourceDeps) {
    if (!deps.noticeSeeds) throw new NotFoundError('Seed files are not available on this server');
    return deps.noticeSeeds.text({ format: NOTICES_FORMAT, notices: [input] });
  },
});

const DAILY_MONTHS: ReadonlySet<number> = new Set([10, 11, 12, 1]);

/** Georgia's counties (the committed outlines), else the lookup list (unit tests). */
async function georgiaCounties(deps: DataSourceDeps): Promise<readonly string[]> {
  const georgia = await deps.countyNames();
  return georgia.length > 0 ? georgia : (await deps.stores.lookups.list('county')).map((c) => c.name);
}

/** The applied load's list (null: none applied yet). */
async function appliedList(deps: DataSourceDeps): Promise<CwdInput | null> {
  const current = await deps.stores.dataLoads.current('cwd', null);
  const parsed = CwdInputSchema.safeParse(current?.input);
  return parsed.success ? parsed.data : null;
}

/** Deer hunts of a hunt year whose CWD notice appears or disappears with the new list. */
async function deerHuntsChanging(
  deps: DataSourceDeps,
  season: number,
  before: readonly CountyNotice[],
  after: readonly CountyNotice[],
): Promise<{ gaining: number; losing: number }> {
  const { hunts } = await deps.stores.hunts.searchHunts(
    { seasonStartYears: [season], animals: ['Deer'] },
    { limit: 100_000 },
  );
  const has = (notices: Map<number, unknown[]>, h: StoredHunt): boolean => (notices.get(h.id)?.length ?? 0) > 0;
  const was = await huntNotices(deps.stores, hunts, before);
  const will = await huntNotices(deps.stores, hunts, after);
  let gaining = 0;
  let losing = 0;
  for (const h of hunts) {
    if (!has(was, h) && has(will, h)) gaining++;
    if (has(was, h) && !has(will, h)) losing++;
  }
  return { gaining, losing };
}
