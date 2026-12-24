import { PDFDocument } from 'pdf-lib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import {
  BEAR_SOURCE_KEY,
  BEAR_ZONE_LAYER,
  BearHarvestSeedSchema,
  type BearHarvestSeed,
  type BearLoad,
} from '../../src/domain/county-harvest.js';
import type { PageProbe, ProbeState, SourceProbes } from '../../src/domain/data-checks.js';
import type { Stores } from '../../src/domain/stores.js';
import { bearHarvestText, readBearHarvest } from '../../src/infra/data/bear-harvest-files.js';
import { readCountyNames, readCountyShapes, readZoneMaps } from '../../src/infra/data/zone-map-files.js';
import { createLogger } from '../../src/lib/logger.js';
import { bearPdfs, HARVEST_SUMMARIES_URL } from '../../src/services/data-sources/bear.js';
import { runChecks } from '../../src/services/data-sources/check.js';
import {
  applyLoad,
  currentInput,
  listSources,
  seedFileOf,
  stageForm,
  stageUpload,
  syncSeedLoads,
} from '../../src/services/data-sources/loads.js';
import type { DataSourceDeps } from '../../src/services/data-sources/types.js';
import { summaryPdf } from '../helpers/bear-pdf.js';
import { memoryStores } from '../helpers/stores.js';

const STAFF = { userId: 'u1', label: 'staff@example.org', requestId: null };
const NOW = new Date('2026-12-06T08:00:00Z');
const PDF_2026 = 'https://georgiawildlife.com/sites/default/files/wrd/pdf/harvest-summaries/bear/2026%20Summary.pdf';

describe('the bear harvest summary as a data source', () => {
  let stores: Stores;
  let committed: BearHarvestSeed;
  let seed: BearHarvestSeed | null;
  let page: PageProbe;
  let deps: DataSourceDeps;

  beforeEach(async () => {
    stores = memoryStores();
    await stores.publicLands.upsertLands([
      { name: 'Cohutta WMA', locationType: 'WMA', zones: [], counties: ['Murray', 'Fannin'], position: null },
    ]);
    const file = await readBearHarvest('seed');
    if (!file) throw new Error('seed/bear-harvest-ga.json is missing');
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
      bearSeeds: {
        read: () => Promise.resolve(seed),
        text: (s) => ({ name: 'bear-harvest-ga.json', text: bearHarvestText(s) }),
      },
      mastSeeds: null,
      noticeSeeds: null,
      countyNames: () => readCountyNames('seed'),
      countyOutlines: () => readCountyShapes('seed'),
      archive: null,
      probes,
    };
  });
  afterEach(async () => {
    await stores.close();
  });

  const stored = async (): Promise<BearHarvestSeed | null> => {
    const text = await stores.areaHarvest.storedSeed(BEAR_SOURCE_KEY);
    return text === null ? null : BearHarvestSeedSchema.parse(JSON.parse(text));
  };
  it('applies the committed seasons oldest first, the newest with the zone chart, and later only changes', async () => {
    expect(await syncSeedLoads(deps, ['bear'])).toEqual({
      applied: ['bear 2019', 'bear 2020', 'bear 2023', 'bear 2024', 'bear 2025'],
      staged: [],
      adopted: [],
    });
    expect(await stored()).toEqual(committed);
    expect(await syncSeedLoads(deps, ['bear'])).toEqual({ applied: [], staged: [], adopted: [] });

    // A fix to one season in the committed file reaches the database at the next start.
    const [latest, ...rest] = committed.seasons;
    if (!latest) throw new Error('no season');
    const fixed = {
      ...latest,
      counties: latest.counties.map((c) => (c.county === 'Banks' ? { ...c, male: 1 } : c)),
      county_subtotal: { ...latest.county_subtotal, male: latest.county_subtotal.male + 1 },
    };
    seed = { ...committed, seasons: [fixed, ...rest] };
    expect(await syncSeedLoads(deps, ['bear'])).toEqual({ applied: ['bear 2025'], staged: [], adopted: [] });
    expect((await stored())?.seasons[0]?.counties.find((c) => c.county === 'Banks')?.male).toBe(1);
  });

  it('adopts summaries stored before loads were recorded', async () => {
    await stores.areaHarvest.replaceBear(committed, new Map());
    expect((await syncSeedLoads(deps, ['bear'])).adopted).toEqual([
      'bear 2019',
      'bear 2020',
      'bear 2023',
      'bear 2024',
      'bear 2025',
    ]);
  });

  it('reads an uploaded PDF, leaves what it can’t place for staff, and takes the typed rest', async () => {
    await syncSeedLoads(deps, ['bear']);
    const upload = (fields: object) =>
      summaryPdf().then((bytes) => stageUpload('bear', 2026, { name: 'summary.PDF', bytes, fields }, deps, STAFF));
    await expect(upload({})).rejects.toThrow('Give the link DNR published the PDF at');

    const load = await upload({ sourceUrl: PDF_2026 });
    expect(load).toMatchObject({ origin: 'upload', status: 'staged', sourceUrl: PDF_2026 });
    const input = (await currentInput('bear', null, deps, load.id)) as BearLoad;
    expect(input.counties).toEqual([
      { county: 'Union', female: 2, male: 3 },
      { county: 'DeKalb', female: 0, male: 0 }, // Georgia's spelling
      { county: 'Dawson', female: null, male: null },
    ]);
    expect(input.wmas).toEqual([
      { wma: 'Cohutta', female: 3, male: 4 },
      { wma: "Coosawattee - Carter's Lake", female: 0, male: 1 },
    ]);
    expect(input.county_subtotal).toEqual({ female: 6, male: 7 });
    expect(input.zones).toEqual([
      { season: 2024, north: 497, central: 5, south: 95 },
      { season: 2025, north: 326, central: 7, south: 157 },
      { season: 2026, north: 401, central: 3, south: 120 },
    ]);
    expect(load.preview.errors).toEqual([
      'Type these counties from the PDF: Dawson',
      'County rows add up to 2 + 3 (female + male), but the PDF’s County SubTotal row says 6 + 7',
    ]);
    expect(load.preview.notMatched).toEqual(["Coosawattee - Carter's Lake"]);
    await expect(applyLoad(load.id, deps, STAFF)).rejects.toThrow(/has errors/);

    // Staff type Dawson in the form, started from the staged load.
    const typed: BearLoad = {
      ...input,
      counties: input.counties.map((c) => (c.county === 'Dawson' ? { ...c, female: 4, male: 4 } : c)),
    };
    const fixed = await stageForm('bear', 2026, typed, deps, STAFF);
    expect(fixed.preview.errors).toEqual([]);
    expect(fixed.preview.facts).toContainEqual({ label: 'On WMAs', value: '61.5%' });
    await applyLoad(fixed.id, deps, STAFF);

    const now = await stored();
    expect(now?.seasons.map((s) => s.season)).toEqual([2026, 2025, 2024, 2023, 2020, 2019]);
    expect(now?.zones.find((z) => z.season === 2026)).toEqual({ season: 2026, north: 401, central: 3, south: 120 });
    expect(now?.zones.find((z) => z.season === 2019)).toEqual(committed.zones[0]); // years the chart lacks stay
    expect(now?.zones_source).toBe(PDF_2026);
    expect(now?.source).toEqual(committed.source);

    // The seed file is the whole committed file with the new season first.
    const file = await seedFileOf(fixed.id, deps);
    expect(file.name).toBe('bear-harvest-ga.json');
    expect(file.text.startsWith(bearHarvestText(committed).slice(0, 120))).toBe(true);
    const written = BearHarvestSeedSchema.parse(JSON.parse(file.text));
    expect(written.seasons[0]?.season).toBe(2026);
    expect(written.seasons.slice(1)).toEqual(committed.seasons);
    expect(written.zones.find((z) => z.season === 2026)?.north).toBe(401);

    // The next year's file still holds it, though git doesn't yet.
    const next = await stageForm('bear', 2027, { ...typed, season: 2027, zones: [] }, deps, STAFF);
    await applyLoad(next.id, deps, STAFF);
    const both = BearHarvestSeedSchema.parse(JSON.parse((await seedFileOf(next.id, deps)).text));
    expect(both.seasons.slice(1)).toEqual(written.seasons);
    expect(both.zones).toEqual(written.zones);
  });

  it('refuses a PDF that isn’t a summary, and a season that doesn’t match', async () => {
    await syncSeedLoads(deps, ['bear']);
    const blank = await PDFDocument.create();
    blank.addPage();
    await expect(
      stageUpload(
        'bear',
        2026,
        { name: 'x.pdf', bytes: await blank.save(), fields: { sourceUrl: PDF_2026 } },
        deps,
        STAFF,
      ),
    ).rejects.toThrow(/type it in the form instead/);
    await expect(
      stageUpload('bear', 2026, { name: 'x.csv', bytes: new Uint8Array(), fields: {} }, deps, STAFF),
    ).rejects.toThrow('Bear harvest summary takes .pdf files');

    const old = (await currentInput('bear', 2024, deps)) as BearLoad;
    const load = await stageForm('bear', 2023, old, deps, STAFF);
    expect(load.preview.errors).toContain('The summary is for 2024, but the load is for 2023');
    const wrong = await stageForm(
      'bear',
      2024,
      { ...old, counties: [...old.counties, { county: 'Atlantis', female: 0, male: 0 }] },
      deps,
      STAFF,
    );
    expect(wrong.preview.errors).toContain('Not Georgia counties: Atlantis');
  });

  it('warns about bears in a county away from the bear zones and their neighbours', async () => {
    await syncSeedLoads(deps, ['bear']);
    const old = (await currentInput('bear', 2024, deps)) as BearLoad;
    const far = (county: string, male: number): BearLoad => ({
      ...old,
      counties: [...old.counties, { county, female: 0, male }],
    });
    const warning = (load: { preview: { warnings: readonly string[] } }): string | undefined =>
      load.preview.warnings.find((w) => w.startsWith('Bears in counties away'));

    // No bear zone map stored yet: nothing to check against.
    expect(warning(await stageForm('bear', 2024, far('Muscogee', 2), deps, STAFF))).toBeUndefined();

    for (const seed of (await readZoneMaps('seed', BEAR_ZONE_LAYER)).values()) {
      await stores.zoneMaps.replace(BEAR_ZONE_LAYER, seed);
    }
    expect(warning(await stageForm('bear', 2024, old, deps, STAFF))).toBeUndefined();
    expect(warning(await stageForm('bear', 2024, far('Muscogee', 2), deps, STAFF))).toBe(
      'Bears in counties away from the bear zones (a typo, or the wrong row?): Muscogee',
    );
    // A row of zeros is fine anywhere.
    expect(warning(await stageForm('bear', 2024, far('Muscogee', 0), deps, STAFF))).toBeUndefined();
  });

  describe('the check of DNR’s Harvest Summaries page', () => {
    const check = () => runChecks(deps, { keys: ['bear'], force: true, maxRequests: 40, now: () => NOW });
    const note = async () => (await stores.sourceChecks.get('bear'))?.note ?? null;
    const html = (...hrefs: string[]) =>
      `<main>${hrefs.map((h) => `<a href="${h}">Bear</a>`).join(' ')}<a href="/deer/2026.pdf">Deer</a></main>`;
    const latestPdf = (): string => committed.seasons[0]?.pdf ?? '';

    beforeEach(async () => {
      await syncSeedLoads(deps, ['bear']);
    });

    it('notes a summary newer than the newest held, and ignores older ones we never loaded', async () => {
      page = {
        notModified: false,
        body: html(
          latestPdf(),
          '/sites/default/files/wrd/pdf/harvest-summaries/bear/NorthGA_BearHarvestSummary_2018.pdf',
        ),
        etag: '"1"',
        lastModified: null,
      };
      expect((await check())[0]).toMatchObject({ outcome: 'unchanged', message: 'The summary we hold is the latest' });
      expect(await note()).toBeNull();

      page = {
        notModified: false,
        body: html(latestPdf(), '/sites/default/files/wrd/pdf/harvest-summaries/bear/2026%20Summary.pdf'),
        etag: '"2"',
        lastModified: null,
      };
      expect((await check())[0]).toMatchObject({ outcome: 'changed', staged: [] });
      expect(await note()).toBe(
        `DNR posted a bear harvest summary we don’t hold: ${PDF_2026}. Download it and upload it here.`,
      );
    });

    it('says when the fall season’s summary is overdue', async () => {
      const sources = await listSources(deps, new Date('2027-10-06T08:00:00Z'));
      expect(sources.find((s) => s.key === 'bear')?.badge).toMatchObject({ kind: 'expected' });
      const before = await listSources(deps, new Date('2026-09-06T08:00:00Z'));
      expect(before.find((s) => s.key === 'bear')?.badge.kind).not.toBe('expected');
    });
  });

  it('lists bear PDF links with the year in their names', () => {
    expect(
      bearPdfs(
        '<a href="/sites/x/bear/2024%20N%20GA%20Harvest%20Summary.ed_.pdf">a</a><a href="/sites/x/bear/notes.pdf">b</a><a href="/deer/2025.pdf">c</a>',
        HARVEST_SUMMARIES_URL,
      ),
    ).toEqual([
      { url: 'https://georgiawildlife.com/sites/x/bear/2024%20N%20GA%20Harvest%20Summary.ed_.pdf', year: 2024 },
      { url: 'https://georgiawildlife.com/sites/x/bear/notes.pdf', year: null },
    ]);
  });
});
