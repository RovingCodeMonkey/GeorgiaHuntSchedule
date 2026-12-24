import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import type { PageProbe, ProbeState, SourceProbes } from '../../src/domain/data-checks.js';
import { ValidationError } from '../../src/domain/errors.js';
import { MastSeedSchema, type MastSeed, type MastSurvey } from '../../src/domain/mast.js';
import type { Stores } from '../../src/domain/stores.js';
import { mastText, readMast } from '../../src/infra/data/mast-files.js';
import { readCountyNames } from '../../src/infra/data/zone-map-files.js';
import { createLogger } from '../../src/lib/logger.js';
import { runChecks } from '../../src/services/data-sources/check.js';
import {
  applyLoad,
  currentInput,
  listSources,
  seedFileOf,
  stageForm,
  syncSeedLoads,
} from '../../src/services/data-sources/loads.js';
import { BEAR_INFO_URL, surveyPdfs } from '../../src/services/data-sources/mast.js';
import type { DataSourceDeps } from '../../src/services/data-sources/types.js';
import { matchMastRoutes } from '../../src/services/mast.js';
import { memoryStores } from '../helpers/stores.js';

const STAFF = { userId: 'u1', label: 'staff@example.org', requestId: null };
const NOW = new Date('2026-10-06T08:00:00Z');
const KEYS = ['mast-routes', 'mast'] as const;
const PDF_2027 = 'https://georgiawildlife.com/sites/default/files/wrd/pdf/hunting/2027%20Mast%20Summary.pdf';

describe('the acorn survey as data sources', () => {
  let stores: Stores;
  let committed: MastSeed;
  let seed: MastSeed | null;
  let page: PageProbe;
  let deps: DataSourceDeps;

  beforeEach(async () => {
    stores = memoryStores();
    await stores.publicLands.upsertLands([
      { name: 'Cohutta WMA', locationType: 'WMA', zones: [], counties: ['Murray', 'Fannin'], position: null },
      { name: 'Allatoona WMA', locationType: 'WMA', zones: [], counties: ['Bartow'], position: null },
    ]);
    const file = await readMast('seed');
    if (!file) throw new Error('seed/mast-ga.json is missing');
    committed = file;
    seed = file;
    page = { notModified: true };
    const probes: SourceProbes = {
      layerEdited: () => Promise.reject(new Error('no layers here')),
      groupFigures: () => Promise.reject(new Error('no layers here')),
      page: (_url: string, _previous: ProbeState) => Promise.resolve(page),
      file: () => Promise.reject(new Error('no files here')),
    };
    deps = {
      stores,
      profile: georgiaProfile,
      logger: createLogger('error'),
      harvestSource: null,
      harvestSourceUrl: null,
      harvestSeeds: null,
      turkeySource: null,
      turkeySeeds: null,
      wmaInfoSource: null,
      wmaInfoSeeds: null,
      landOutlineSource: null,
      landShapeSeeds: null,
      landAreaSeeds: null,
      rutSeeds: null,
      bearSeeds: null,
      mastSeeds: {
        read: () => Promise.resolve(seed),
        ecoregions: () => Promise.resolve(null),
        text: (s) => ({ name: 'mast-ga.json', text: mastText(s) }),
      },
      noticeSeeds: null,
      countyNames: () => readCountyNames('seed'),
      countyOutlines: () => Promise.resolve(null),
      archive: null,
      probes,
    };
  });
  afterEach(async () => {
    await stores.close();
  });

  const latest = (): MastSurvey => {
    const s = committed.surveys.at(-1);
    if (!s) throw new Error('no survey');
    return s;
  };
  /** Next year's survey, started like the form starts it: last year's routes, ratings typed. */
  const nextYear = (): MastSurvey => ({
    ...latest(),
    season: 2027,
    surveyed_on: '2027-09-07',
    pdf: PDF_2027,
    routes: latest().routes.map((r) => ({ ...r, total_oak: 'Fair' })),
  });
  const ownRoutes = async (land: string): Promise<string[]> => {
    const id = (await stores.publicLands.listDetailed()).find((l) => l.name === land)?.id ?? 0;
    return ((await stores.mast.routeLinks([id])).get(id) ?? []).map((l) => `${l.route} (${l.relation})`);
  };

  it('applies the committed routes, then the surveys, and later only stages changes staff didn’t make', async () => {
    expect(await syncSeedLoads(deps, KEYS)).toEqual({ applied: ['mast-routes', 'mast 2026'], staged: [], adopted: [] });
    expect(await stores.mast.seasons()).toEqual([2026]);
    expect(await ownRoutes('Cohutta WMA')).toEqual([
      'Cohutta, Watson Gap (own)',
      'Cohutta, West Cowpen (own)',
      'Blue Ridge Lake (nearby)',
    ]);
    expect(await syncSeedLoads(deps, KEYS)).toEqual({ applied: [], staged: [], adopted: [] });

    // A new survey in the committed file reaches the database at the next start.
    seed = { ...committed, surveys: [...committed.surveys, nextYear()] };
    expect(await syncSeedLoads(deps, KEYS)).toEqual({ applied: ['mast 2027'], staged: [], adopted: [] });
    expect(await stores.mast.seasons()).toEqual([2026, 2027]);
  });

  it('adopts surveys and routes stored before loads were recorded', async () => {
    const { links } = await matchMastRoutes(stores, committed, georgiaProfile);
    await stores.mast.replace(committed, links);
    expect(await syncSeedLoads(deps, KEYS)).toEqual({ applied: [], staged: [], adopted: ['mast-routes', 'mast 2026'] });
  });

  it('takes a typed survey, previews it, and writes the whole committed file as its seed file', async () => {
    await syncSeedLoads(deps, KEYS);
    expect(await currentInput('mast', 2026, deps)).toEqual(latest());

    const typed: MastSurvey = {
      ...nextYear(),
      routes: nextYear()
        .routes.filter((r) => r.route !== 'Wilson Shoals')
        .map((r) =>
          r.route === 'Allatoona'
            ? { ...r, white_oak: null, red_oak: null, chestnut_oak: null, total_oak: null, hickory: null }
            : r,
        ),
    };
    const load = await stageForm('mast', 2027, typed, deps, STAFF);
    expect(load).toMatchObject({ origin: 'form', status: 'staged', seasonStartYear: 2027, sourceUrl: PDF_2027 });
    expect(load.preview.errors).toEqual([]);
    expect(load.preview.warnings).toEqual([
      'Not in this survey (DNR didn’t rate them?): Wilson Shoals',
      'No ratings typed for: Allatoona',
    ]);
    expect(load.preview.counts).toMatchObject({ added: typed.routes.length + 1 + 3 + 1, changed: 0 });
    expect(load.preview.facts).toContainEqual({ label: 'Surveyed on', value: '2027-09-07' });
    await applyLoad(load.id, deps, STAFF);
    expect(await stores.mast.seasons()).toEqual([2026, 2027]);
    expect((await stores.mast.survey(2027))?.routes.get('Berry College')?.total_oak).toBe('Fair');

    const file = await seedFileOf(load.id, deps);
    expect(file.name).toBe('mast-ga.json');
    const written = MastSeedSchema.parse(JSON.parse(file.text));
    expect(written.surveys.map((s) => s.season)).toEqual([2026, 2027]);
    expect(written.routes).toEqual(committed.routes);
    expect(file.text).toBe(mastText(written));
  });

  it('puts every survey staff applied into the file, also one git doesn’t have yet', async () => {
    await syncSeedLoads(deps, KEYS);
    const apply = async (season: number): Promise<number> => {
      const load = await stageForm('mast', season, { ...nextYear(), season }, deps, STAFF);
      return (await applyLoad(load.id, deps, STAFF)).id;
    };
    const first = await apply(2027);
    const second = await apply(2028);
    const routes = await stageForm('mast-routes', null, { routes: [...committed.routes].reverse() }, deps, STAFF);
    await applyLoad(routes.id, deps, STAFF);
    const texts = await Promise.all([first, second, routes.id].map(async (id) => (await seedFileOf(id, deps)).text));
    expect(new Set(texts).size).toBe(1);
    const seasons = (JSON.parse(texts[0] ?? '') as MastSeed).surveys.map((s) => s.season);
    expect(seasons).toEqual([2026, 2027, 2028]);
  });

  it('refuses a survey for another year, a route the table lacks and a route twice', async () => {
    await syncSeedLoads(deps, KEYS);
    const survey = nextYear();
    const first = survey.routes[0];
    if (!first) throw new Error('no route');
    const load = await stageForm(
      'mast',
      2028,
      { ...survey, routes: [...survey.routes, first, { ...first, route: 'Atlantis' }] },
      deps,
      STAFF,
    );
    expect(load.preview.errors).toEqual([
      'The survey says 2027, but the load is for 2028',
      `${first.route} is listed twice`,
      'Atlantis isn’t in the route table: add it there first (Acorn survey routes)',
    ]);
    await expect(applyLoad(load.id, deps, STAFF)).rejects.toBeInstanceOf(ValidationError);
  });

  it('edits the route table: links a new route, and refuses removing a surveyed route or an unknown county', async () => {
    await syncSeedLoads(deps, KEYS);
    const routes = [
      ...committed.routes,
      { route: 'Grassy Mountain', wma: 'Cohutta WMA', counties: [] },
      { route: 'Nowhere Ridge', wma: 'Nowhere WMA', counties: [] },
    ];
    const load = await stageForm('mast-routes', null, { routes }, deps, STAFF);
    expect(load.preview.errors).toEqual([]);
    expect(load.preview.counts.added).toBe(2);
    expect(load.preview.changes.find((c) => c.label === 'Grassy Mountain')?.after).toEqual({
      WMA: 'Cohutta WMA',
      Counties: '—',
      'Public land': 'Cohutta WMA',
      'Lands nearby': 0,
    });
    expect(load.preview.warnings).toContain(
      'Nowhere Ridge: Nowhere WMA matches no public land, so the route shows on no area page',
    );
    await applyLoad(load.id, deps, STAFF);
    expect(await ownRoutes('Cohutta WMA')).toContain('Grassy Mountain (own)');
    const file = JSON.parse((await seedFileOf(load.id, deps)).text) as MastSeed;
    expect(file.routes.map((r) => r.route)).toContain('Grassy Mountain');
    expect(file.surveys).toEqual(committed.surveys);

    const bad = await stageForm(
      'mast-routes',
      null,
      {
        routes: [
          ...committed.routes.filter((r) => r.route !== 'Allatoona'),
          { route: 'Atlantis Lake', wma: null, counties: ['Atlantis'] },
        ],
      },
      deps,
      STAFF,
    );
    expect(bad.preview.errors).toEqual([
      'Atlantis Lake: Atlantis isn’t one of our Georgia counties',
      'Allatoona is in the 2026 survey, so it can’t be removed',
    ]);
    await expect(stageForm('mast-routes', null, { routes: [...routes, routes[0]] }, deps, STAFF)).rejects.toThrow(
      /a route is listed twice/,
    );
  });

  describe('the check of DNR’s bear page', () => {
    const check = () => runChecks(deps, { keys: ['mast'], force: true, maxRequests: 40, now: () => NOW });
    const note = async () => (await stores.sourceChecks.get('mast'))?.note ?? null;
    const html = (...hrefs: string[]) =>
      `<main>${hrefs.map((h) => `<a href="${h}">Survey</a>`).join(' ')}<a href="/bear-rules.pdf">Rules</a></main>`;

    beforeEach(async () => {
      await syncSeedLoads(deps, KEYS);
    });

    it('notes a survey PDF we don’t hold, and stays quiet about the one we do', async () => {
      page = { notModified: false, body: html(latest().pdf), etag: '"1"', lastModified: null };
      expect((await check())[0]).toMatchObject({ outcome: 'unchanged', message: 'The survey we hold is the latest' });
      expect(await note()).toBeNull();

      page = {
        notModified: false,
        body: html('/sites/default/files/wrd/pdf/hunting/2027%20Mast%20Summary.pdf'),
        etag: '"2"',
        lastModified: null,
      };
      expect((await check())[0]).toMatchObject({ outcome: 'changed', staged: [] });
      expect(await note()).toBe(
        `DNR posted an acorn survey we don’t hold: ${PDF_2027}. Type it in with Enter a survey.`,
      );

      page = { notModified: true };
      expect((await check())[0]?.outcome).toBe('unchanged');
      expect(await note()).toMatch(/we don’t hold/);
    });

    it('says when a September survey is overdue', async () => {
      const [report] = await runChecks(deps, {
        keys: ['mast'],
        force: true,
        maxRequests: 40,
        now: () => new Date('2027-10-06T08:00:00Z'),
      });
      expect(report?.outcome).toBe('unchanged');
      const mast = (await listSources(deps, new Date('2027-10-06T08:00:00Z'))).find((s) => s.key === 'mast');
      expect(mast?.badge).toMatchObject({ kind: 'expected' });
    });
  });

  it('reads survey PDF links, absolute and relative, and ignores other PDFs', () => {
    expect(
      surveyPdfs(
        '<a href="http://georgiawildlife.com/a/2026%20Mast%20Summary.pdf">x</a> <a href=\'/b/mast-2025.PDF\'>y</a> <a href="/rules.pdf">z</a>',
        BEAR_INFO_URL,
      ),
    ).toEqual([
      'https://georgiawildlife.com/a/2026%20Mast%20Summary.pdf',
      'https://georgiawildlife.com/b/mast-2025.PDF',
    ]);
  });
});
