import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import {
  ANTLERS_FORMAT,
  DEER_REGISTRY_FORMAT,
  type AntlerArea,
  type AntlersSeed,
  type ClashAnswerInput,
  type ClashChoice,
  type DeerRegistrySeed,
} from '../../src/domain/antlers.js';
import type { SourceProbes } from '../../src/domain/data-checks.js';
import type { SourceArchive } from '../../src/domain/data-sources.js';
import { ConflictError, ValidationError } from '../../src/domain/errors.js';
import type { Stores } from '../../src/domain/stores.js';
import { antlersText, deerRegistryText } from '../../src/infra/data/antler-files.js';
import { readCountyNames } from '../../src/infra/data/zone-map-files.js';
import type { Logger, LogFields } from '../../src/lib/logger.js';
import { landAntlerScores, refreshAntlerEstimates } from '../../src/services/antlers.js';
import { runChecks } from '../../src/services/data-sources/check.js';
import { parseRegistryHtml } from '../../src/services/data-sources/deer-registry.js';
import {
  applyLoad,
  restoreLoad,
  saveChoices,
  seedFileOf,
  stageFetch,
  stageUpload,
  syncSeedLoads,
} from '../../src/services/data-sources/loads.js';
import type { DataSourceDeps } from '../../src/services/data-sources/types.js';
import { memoryStores } from '../helpers/stores.js';

const STAFF = { userId: 'u1', label: 'staff@example.org', requestId: null };
const OTHER = { userId: 'u2', label: 'other@example.org', requestId: null };
const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);
const at = (inches: number, eighths = 0): number => inches * 8 + eighths;

/** Made-up hunters: none of these may be stored, logged, previewed or archived. */
const NAMES = ['Zebulon Quackenbush', 'Ottoline Fairweather', 'Barnaby Pennywhistle'];

const row = (cells: readonly string[]): string => `<tr>${cells.map((c) => `<td>${c}</td>`).join('')}</tr>`;
const HEADER = row(['<strong>Hunter/Owner</strong>', 'Record Type', 'Score', 'County', 'Kill Method', 'Year']);

/** A registry page: a heading row, the header, then rows (the first a repeat of the second). */
function registryPage(rows: readonly (readonly string[])[]): string {
  return `<html><body><table><tr><td colspan="6">Deer Registry Results</td></tr>${HEADER}${rows.map(row).join('\n')}</table></body></html>`;
}
const PAGE_ROWS: readonly (readonly string[])[] = [
  [NAMES[0] ?? '', 'Non-Typical', '248 4/8', 'Telfair', 'Firearms', '1998'],
  [NAMES[0] ?? '', 'Non-Typical', '248 4/8', 'Telfair', 'Firearms', '1998'],
  [NAMES[1] ?? '', 'Typical', '180 1/8', 'Monroe', 'Archery', '2038'],
  [NAMES[2] ?? '', 'Typical', '170', 'Chattahooch', 'Blackpowde', ''],
  ['', '', '160 2/8', 'Olgethorpe', 'Found', '1990'],
  ['', 'Typical', '155', 'Unknown', 'Firearms', '1985'],
  ['', 'Typical', '', 'Henry&#39;', 'Firearms', '1985'],
];

function capturingLogger(lines: string[]): Logger {
  const log = (msg: string, fields?: LogFields): void => {
    lines.push(`${msg} ${JSON.stringify(fields ?? {})}`);
  };
  const logger: Logger = { debug: log, info: log, warn: log, error: log, child: () => logger };
  return logger;
}

describe('the trophy antler sources', () => {
  let stores: Stores;
  let deps: DataSourceDeps;
  let antlersSeed: AntlersSeed | null;
  let registrySeed: DeerRegistrySeed | null;
  let page: string;
  let logLines: string[];
  let archived: Uint8Array[];
  const landIds = new Map<string, number>();

  beforeEach(async () => {
    stores = memoryStores();
    const land = (name: string, counties: string[]) => ({
      name,
      locationType: 'WMA' as const,
      zones: [],
      counties,
      position: { lat: 33, lon: -83.5 },
    });
    await stores.publicLands.upsertLands([
      land('Cedar Creek WMA', ['Jasper', 'Putnam']),
      land('Rich Mountain WMA', ['Gilmer']),
      land('Rich Mountain WMA— Cartecay Tract', ['Gilmer']),
      land('Clarks Hill WMA – East', ['McDuffie']),
      land('Clarks Hill WMA – West', ['McDuffie']),
      land('Oaky Woods WMA', ['Houston']),
      land('Monroe Test Land', ['Monroe', 'Telfair', 'Chattahoochee', 'Oglethorpe', 'Henry']),
    ]);
    landIds.clear();
    for (const l of await stores.publicLands.listDetailed()) landIds.set(l.name, l.id);
    await stores.areaHarvest.fillCountyAreas(
      new Map(['jasper', 'putnam', 'gilmer', 'mcduffie', 'houston', 'monroe'].map((c) => [c, 400])),
    );
    antlersSeed = null;
    registrySeed = null;
    page = registryPage(PAGE_ROWS);
    logLines = [];
    archived = [];
    const archive: SourceArchive = {
      put: (_key, b) => {
        archived.push(b);
        return Promise.resolve(`raw/x/${String(archived.length)}.json`);
      },
      putAt: () => Promise.resolve(),
      get: () => Promise.resolve(null),
      putSeed: (_name, text) => {
        archived.push(new TextEncoder().encode(text));
        return Promise.resolve();
      },
      getSeed: () => Promise.resolve(null),
    };
    const probes: SourceProbes = {
      layerEdited: () => Promise.reject(new Error('no layers')),
      groupFigures: () => Promise.reject(new Error('no layers')),
      page: () => Promise.reject(new Error('no pages')),
      file: () => Promise.reject(new Error('no files')),
      postForm: () => Promise.resolve(page),
    };
    deps = {
      stores,
      profile: georgiaProfile,
      logger: capturingLogger(logLines),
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
      mastSeeds: null,
      bearSeeds: null,
      noticeSeeds: null,
      antlerSeeds: {
        read: () => Promise.resolve(antlersSeed),
        write: () => Promise.resolve('seed/antlers-ga.json'),
        text: (s) => ({ name: 'antlers-ga.json', text: antlersText(s) }),
      },
      deerRegistrySeeds: {
        read: () => Promise.resolve(registrySeed),
        write: () => Promise.resolve('seed/deer-registry.json'),
        text: (s) => ({ name: 'deer-registry.json', text: deerRegistryText(s) }),
      },
      countyNames: () => readCountyNames('seed'),
      countyOutlines: () => Promise.resolve(null),
      archive,
      probes,
    };
  });
  afterEach(async () => {
    await stores.close();
  });

  describe('the Georgia Deer Registry', () => {
    it('reads the list without hunters’ names, dropping repeats and cleaning counties and years', () => {
      const read = parseRegistryHtml(page, georgiaProfile.trophy.registry, 2026);
      expect(read).toMatchObject({ repeats: 1, unreadable: 1 });
      expect(read.rows).toEqual([
        { county: 'Telfair', score_eighths: at(248, 4), non_typical: true, method: 'Firearms', year: 1998 },
        { county: 'Monroe', score_eighths: at(180, 1), non_typical: false, method: 'Archery', year: null },
        { county: 'Chattahoochee', score_eighths: at(170), non_typical: false, method: 'Muzzleloader', year: null },
        { county: 'Oglethorpe', score_eighths: at(160, 2), non_typical: null, method: 'Found', year: 1990 },
        { county: 'Unknown', score_eighths: at(155), non_typical: false, method: 'Firearms', year: 1985 },
      ]);
      for (const name of NAMES) expect(JSON.stringify(read)).not.toContain(name);
    });

    it('refuses a page whose columns changed', () => {
      const changed = page.replace('Kill Method', 'Weapon');
      expect(() => parseRegistryHtml(changed, georgiaProfile.trophy.registry, 2026)).toThrow(ValidationError);
    });

    it('stages a fetch with no names anywhere, skips unknown counties, and refuses a short page later', async () => {
      const load = await stageFetch('deer-registry', null, deps, STAFF);
      expect(load.preview.errors).toEqual([]);
      expect(load.preview.warnings).toEqual(['1 rows name no Georgia county and are skipped: Unknown']);
      expect(load.preview.facts).toContainEqual({ label: 'Bucks', value: 4 });
      await applyLoad(load.id, deps, STAFF);
      expect(await stores.antlers.registrySize()).toBe(4);
      expect((await stores.antlers.registryByCounty()).get('Telfair')).toMatchObject({ count: 1 });

      const everywhere = [
        JSON.stringify(load),
        JSON.stringify(await stores.dataLoads.get(load.id)),
        logLines.join('\n'),
        ...archived.map((b) => new TextDecoder().decode(b)),
        (await seedFileOf(load.id, deps)).text,
        JSON.stringify(await stores.audit.list({ limit: 100 })),
      ].join('\n');
      for (const name of NAMES) expect(everywhere).not.toContain(name);

      // Half the rows gone: a misread page, stopped.
      page = registryPage(PAGE_ROWS.slice(0, 3));
      const short = await stageFetch('deer-registry', null, deps, STAFF);
      expect(short.preview.errors).toEqual([
        'Only 2 rows, against 4 held now: a short or misread page (fewer than 90%)',
      ]);
    });

    it('is checked monthly, staging only a changed list', async () => {
      const check = () =>
        runChecks(deps, { keys: ['deer-registry'], force: true, maxRequests: 5, now: () => new Date() });
      const [first] = await check();
      expect(first).toMatchObject({ outcome: 'staged' });
      const staged = first?.staged[0];
      if (staged === undefined) throw new Error('nothing staged');
      await applyLoad(staged, deps, STAFF);
      const [second] = await check();
      expect(second?.outcome).toBe('unchanged');
    });

    it('loads the committed file on a fresh database', async () => {
      registrySeed = {
        format: DEER_REGISTRY_FORMAT,
        source: { name: 'Georgia Deer Registry', url: georgiaProfile.trophy.registry.pageUrl },
        rows: parseRegistryHtml(page, georgiaProfile.trophy.registry, 2026).rows,
      };
      expect(await syncSeedLoads(deps, ['deer-registry'])).toEqual({
        applied: ['deer-registry'],
        staged: [],
        adopted: [],
      });
      expect(await syncSeedLoads(deps, ['deer-registry'])).toEqual({ applied: [], staged: [], adopted: [] });
    });
  });

  describe('the trophy list', () => {
    const area = (name: string, inches: number, extra: Partial<AntlerArea> = {}): AntlerArea => ({
      name,
      score_eighths: at(inches),
      non_typical: false,
      method: 'Firearms',
      estimate: false,
      ...extra,
    });
    const list = (areas: AntlerArea[]): AntlersSeed => ({
      format: ANTLERS_FORMAT,
      source: { name: 'Georgia Outdoor News', url: null },
      areas,
      counties: [{ county: 'Jasper', score_eighths: at(188), non_typical: false, method: null }],
    });
    const upload = (seed: AntlersSeed) =>
      stageUpload('antlers', null, { name: 'list.json', bytes: bytes(JSON.stringify(seed)), fields: {} }, deps, STAFF);
    const scoreOf = async (name: string) => (await landAntlerScores(stores)).get(landIds.get(name) ?? -1);
    const version = async (name: string) => (await stores.antlers.detail(landIds.get(name) ?? -1)).version;
    const setStaff = async (name: string, inches: number, actor = STAFF) =>
      stores.antlers.setStaff(
        landIds.get(name) ?? -1,
        {
          kind: 'scored',
          score_eighths: at(inches),
          non_typical: false,
          method: 'Archery',
          reason: 'Seen the score sheet',
        },
        await version(name),
        actor,
      );

    it('reads the brief’s columns as a pipe table or a CSV, with county records', async () => {
      const table = [
        'Rank | Public_Hunting_Area | Score | Score_Type | Weapon_Type | County_Record_Reference',
        '--- | --- | --- | --- | --- | ---',
        '1 | Cedar Creek WMA | 172 3/8* | Official | Firearm (Default) | Jasper 199 5/8',
        '2 | Clarks Hill WMA (East & West) | 150 | Official | Bow (b) | McDuffie 170 4/8*',
        '3 | Oaky Woods WMA | ~120" | Unscored Estimate | N/A (Unscored) | Houston 196 2/8*',
        '4 | Rich Mountain WMA | ~140 0/8 | Official | Firearm (Default) | Bordering Gilmer 192 4/8*',
      ].join('\n');
      const load = await stageUpload(
        'antlers',
        null,
        { name: 'brief.md', bytes: bytes(table), fields: {} },
        deps,
        STAFF,
      );
      expect(load.preview.errors).toEqual([]);
      const csv = [
        'Area,Score,Score_Type,Weapon_Type,County_Record_Reference,Lands',
        '"Cedar Creek WMA",172 3/8*,Official,Firearm (Default),Jasper 199 5/8,Cedar Creek WMA',
        '"Clarks Hill WMA (East & West)",150,Official,Bow (b),McDuffie 170 4/8*,Clarks Hill WMA – East; Clarks Hill WMA – West',
      ].join('\r\n');
      const fromCsv = await stageUpload(
        'antlers',
        null,
        { name: 'list.csv', bytes: bytes(csv), fields: {} },
        deps,
        STAFF,
      );
      expect(fromCsv.preview.errors).toEqual([]);
      const input = (await stores.dataLoads.get(load.id))?.input as AntlersSeed;
      expect(input.areas.map((a) => [a.name, a.score_eighths, a.non_typical, a.method, a.estimate])).toEqual([
        ['Cedar Creek WMA', at(172, 3), true, 'Firearms', false],
        ['Clarks Hill WMA (East & West)', at(150), false, 'Archery', false],
        ['Rich Mountain WMA', at(140), false, 'Firearms', true],
      ]);
      expect(input.counties.map((c) => c.county)).toEqual(['Jasper', 'McDuffie', 'Houston', 'Gilmer']);
    });

    it('stops a load with an impossible score, an area listed twice or a county that doesn’t exist', async () => {
      const bad = list([area('Cedar Creek WMA', 300), area('Oaky Woods WMA', 150), area('Oaky Woods WMA', 151)]);
      const load = await upload({
        ...bad,
        counties: [...bad.counties, { county: 'Atlantis', score_eighths: at(150), non_typical: false, method: null }],
      });
      expect(load.preview.errors).toEqual([
        'Cedar Creek WMA: 300 0/8″ is outside 60–260″',
        'Oaky Woods WMA is listed twice with different scores',
        'Atlantis isn\u2019t one of our Georgia counties'.replace('\u2019', "'"),
      ]);
      await expect(applyLoad(load.id, deps, STAFF)).rejects.toThrow(ValidationError);
    });

    it('applies a list: scored bucks, a tract taking its parent’s, and estimates for the rest', async () => {
      const load = await upload(list([area('Rich Mountain WMA', 150), area('Clarks Hill WMA (East & West)', 140)]));
      expect(load.preview.notMatched).toEqual([]);
      await applyLoad(load.id, deps, STAFF);
      expect(await scoreOf('Rich Mountain WMA')).toMatchObject({ kind: 'scored', score_eighths: at(150) });
      expect(await scoreOf('Rich Mountain WMA— Cartecay Tract')).toMatchObject({
        kind: 'parent',
        score_eighths: at(150),
      });
      expect(await scoreOf('Clarks Hill WMA – West')).toMatchObject({ kind: 'scored', score_eighths: at(140) });
      // No registry bucks: 103 + 0 + 3.7 ln(46) = 117.2.
      expect(await scoreOf('Oaky Woods WMA')).toMatchObject({ kind: 'estimate', score_eighths: at(117) });
      expect(await stores.antlers.countyRecords()).toEqual([
        { county: 'Jasper', score_eighths: at(188), non_typical: false, method: null },
      ]);
      // Working the estimates out again changes nothing.
      expect((await refreshAntlerEstimates(stores, georgiaProfile)).changed).toBe(false);
    });

    /** The same answer to every clash of a load, for the staff scores its preview shows. */
    const answerAll = async (id: number, choice: ClashChoice): Promise<Record<string, ClashAnswerInput>> =>
      Object.fromEntries(
        ((await stores.dataLoads.get(id))?.preview.clashes ?? []).map((c) => [
          String(c.landId),
          { choice, staff_updated_at: c.staff.updatedAt },
        ]),
      );

    it('settles staff’s scores against a new list, asking only about clashes', async () => {
      await applyLoad(
        (await upload(list([area('Cedar Creek WMA', 150), area('Oaky Woods WMA', 140)]))).id,
        deps,
        STAFF,
      );
      await setStaff('Cedar Creek WMA', 160);
      await setStaff('Oaky Woods WMA', 145);

      // Cedar Creek's list score moves (a clash); Oaky Woods' now agrees with staff (dropped).
      const next = await upload(list([area('Cedar Creek WMA', 155), area('Oaky Woods WMA', 145)]));
      expect(next.openClashCount).toBe(1);
      expect(next.preview.clashes?.map((c) => [c.landName, c.listed?.score_eighths])).toEqual([
        ['Cedar Creek WMA', at(155)],
      ]);
      expect(next.preview.warnings).toContain(
        'Staff’s score for Oaky Woods WMA is removed: the list now agrees with it',
      );
      await expect(applyLoad(next.id, deps, STAFF)).rejects.toThrow(ConflictError);

      // Staff keep theirs; then another admin changes it, so the answer no longer holds.
      const answered = await saveChoices(next.id, await answerAll(next.id, 'staff'), deps, STAFF);
      expect(answered.openClashCount).toBe(0);
      await setStaff('Cedar Creek WMA', 162, OTHER);
      await expect(applyLoad(next.id, deps, STAFF)).rejects.toThrow('1 clash needs an answer');
      expect((await stores.dataLoads.get(next.id))?.openClashCount).toBe(1);

      await saveChoices(next.id, await answerAll(next.id, 'staff'), deps, STAFF);
      await applyLoad(next.id, deps, STAFF);
      expect(await scoreOf('Cedar Creek WMA')).toMatchObject({ source: 'staff', score_eighths: at(162) });
      expect(await scoreOf('Oaky Woods WMA')).toMatchObject({ source: 'list', score_eighths: at(145) });

      // Keeping staff's remembered the list's 155: the same list doesn't ask again.
      const again = await upload(
        list([area('Cedar Creek WMA', 155), area('Oaky Woods WMA', 145, { method: 'Archery' })]),
      );
      expect(again.preview.clashes).toEqual([]);

      // A restored older list (150) clashes again; choosing the list's removes staff's score.
      const first = (await stores.dataLoads.list('antlers', { limit: 10 })).at(-1);
      if (!first) throw new Error('no first load');
      const restored = await restoreLoad(first.id, deps, STAFF);
      expect(restored.openClashCount).toBe(1);
      await saveChoices(restored.id, await answerAll(restored.id, 'list'), deps, STAFF);
      await applyLoad(restored.id, deps, STAFF);
      expect(await scoreOf('Cedar Creek WMA')).toMatchObject({ source: 'list', score_eighths: at(150) });
      const audit = await stores.audit.list({ limit: 100 });
      expect(audit.entries.map((e) => e.action)).toEqual(
        expect.arrayContaining(['antlers.set', 'antlers.clear', 'antlers.rebase']),
      );
    });

    it('stages a changed seed file that clashes, even while the data came from seed files', async () => {
      antlersSeed = list([area('Cedar Creek WMA', 150)]);
      expect(await syncSeedLoads(deps, ['antlers'])).toMatchObject({ applied: ['antlers'] });
      await setStaff('Cedar Creek WMA', 160);
      antlersSeed = list([area('Cedar Creek WMA', 155)]);
      expect(await syncSeedLoads(deps, ['antlers'])).toEqual({ applied: [], staged: ['antlers'], adopted: [] });
      expect(await scoreOf('Cedar Creek WMA')).toMatchObject({ source: 'staff' });
      // Without a clash, a changed seed file still applies itself.
      antlersSeed = list([area('Cedar Creek WMA', 150), area('Oaky Woods WMA', 130)]);
      expect(await syncSeedLoads(deps, ['antlers'])).toMatchObject({ applied: ['antlers'] });
    });
  });
});
