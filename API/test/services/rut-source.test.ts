import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import type { FileProbe, ProbeState, SourceProbes } from '../../src/domain/data-checks.js';
import { ValidationError } from '../../src/domain/errors.js';
import type { RutSeed } from '../../src/domain/rut.js';
import type { Stores } from '../../src/domain/stores.js';
import { readRutMap, rutMapText } from '../../src/infra/data/rut-files.js';
import { readCountyNames } from '../../src/infra/data/zone-map-files.js';
import { createLogger } from '../../src/lib/logger.js';
import { runChecks } from '../../src/services/data-sources/check.js';
import {
  applyLoad,
  currentInput,
  restoreLoad,
  seedFileOf,
  stageForm,
  stageUpload,
  syncSeedLoads,
} from '../../src/services/data-sources/loads.js';
import { isAllowedRutPdfUrl, rutFromCsv } from '../../src/services/data-sources/rut.js';
import type { DataSourceDeps } from '../../src/services/data-sources/types.js';
import { memoryStores } from '../helpers/stores.js';

const STAFF = { userId: 'u1', label: 'staff@example.org', requestId: null };
const NOW = new Date('2026-12-06T08:00:00Z');
const CRLF = String.fromCharCode(13, 10);
const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);
const NEW_MAP = {
  sourceKey: 'ga-dnr-2027',
  sourceName: 'DNR rut map 2027',
  sourceUrl: 'https://georgiawildlife.com/rut-map',
};

/** The committed map with one county's week (and flag) changed. */
const withCounty = (map: RutSeed, county: string, peak_start: string, low_sample = false): RutSeed => ({
  ...map,
  counties: map.counties.map((c) => (c.county === county ? { county, peak_start, low_sample } : c)),
});

describe('the deer rut map as a data source', () => {
  let stores: Stores;
  let committed: RutSeed;
  let seed: RutSeed | null;
  let head: FileProbe;
  let heads: string[];
  let deps: DataSourceDeps;

  beforeEach(async () => {
    stores = memoryStores();
    const map = await readRutMap('seed');
    if (!map) throw new Error('seed/rut-ga.json is missing');
    committed = map;
    seed = map;
    head = { notModified: false, etag: '"a"', lastModified: 'Mon, 05 Jan 2015 00:00:00 GMT', length: 1000 };
    heads = [];
    const probes: SourceProbes = {
      layerEdited: () => Promise.reject(new Error('no layers here')),
      groupFigures: () => Promise.reject(new Error('no layers here')),
      page: () => Promise.reject(new Error('no pages here')),
      file: (url: string, previous: ProbeState) => {
        heads.push(`${url} ${previous.etag ?? '-'}`);
        return Promise.resolve(head);
      },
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
      rutSeeds: {
        read: () => Promise.resolve(seed),
        write: () => Promise.resolve('seed/rut-ga.json'),
        text: (s) => ({ name: 'rut-ga.json', text: rutMapText(s) }),
      },
      mastSeeds: null,
      bearSeeds: null,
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

  const weekOf = async (county: string): Promise<string | undefined> =>
    (await stores.rut.active())?.counties.find((c) => c.county === county)?.peak_start;

  it('applies the committed map, takes a one-county fix, and then only stages a changed file', async () => {
    expect(await syncSeedLoads(deps, ['rut'])).toEqual({ applied: ['rut'], staged: [], adopted: [] });
    expect(await weekOf('Appling')).toBe('11-03');
    expect(await syncSeedLoads(deps, ['rut'])).toEqual({ applied: [], staged: [], adopted: [] });

    // Staff move Appling a week later: one row changes, nothing else to warn about.
    expect(await currentInput('rut', null, deps)).toEqual(committed);
    const load = await stageForm('rut', null, withCounty(committed, 'Appling', '11-10', true), deps, STAFF);
    expect(load).toMatchObject({ origin: 'form', status: 'staged', sourceUrl: 'https://georgiawildlife.com/rut-map' });
    expect(load.preview.counts).toEqual({ added: 0, changed: 1, removed: 0, unchanged: 158 });
    expect(load.preview.changes[0]).toMatchObject({
      label: 'Appling County',
      before: { 'Peak week': 'Nov 3', 'Less certain': 'No' },
      after: { 'Peak week': 'Nov 10', 'Less certain': 'Yes' },
    });
    expect(load.preview.facts).toEqual([
      { label: 'Counties', value: 159 },
      { label: 'Peak weeks', value: 11 },
      { label: 'Less certain counties', value: 5 },
    ]);
    expect(load.preview.errors).toEqual([]);
    expect(load.preview.warnings).toEqual([]);
    await applyLoad(load.id, deps, STAFF);
    expect(await weekOf('Appling')).toBe('11-10');

    // A changed committed file no longer overwrites what staff applied: it waits for review.
    seed = withCounty(committed, 'Bacon', '11-03');
    expect(await syncSeedLoads(deps, ['rut'])).toEqual({ applied: [], staged: ['rut'], adopted: [] });
    expect(await weekOf('Bacon')).toBe('10-27');

    // The load's seed file is the committed format.
    const file = await seedFileOf(load.id, deps);
    expect(file.name).toBe('rut-ga.json');
    expect(JSON.parse(file.text)).toEqual(withCounty(committed, 'Appling', '11-10', true));
  });

  it('adopts a map stored before loads were recorded', async () => {
    await stores.rut.replace(committed);
    expect(await syncSeedLoads(deps, ['rut'])).toEqual({ applied: [], staged: [], adopted: ['rut'] });
  });

  it('takes a new map as a CSV, warns about a new week and a missing county, and restores the old map', async () => {
    await syncSeedLoads(deps, ['rut']);
    const original = (await stores.dataLoads.list('rut', { limit: 50 }))[0];
    const rows = committed.counties
      .filter((c) => c.county !== 'Worth')
      .map(
        (c) =>
          `${c.county},${c.county === 'Appling' ? '11/5' : c.peak_start.replace('-', '/')},${c.low_sample ? '*' : ''}`,
      );
    const csv = [`${String.fromCharCode(0xfeff)}County,Peak_Start,Low_Sample`, ...rows].join(CRLF);
    const load = await stageUpload(
      'rut',
      null,
      { name: 'rut-2027.CSV', bytes: bytes(csv), fields: NEW_MAP },
      deps,
      STAFF,
    );
    expect(load).toMatchObject({ origin: 'upload', status: 'staged', sourceUrl: NEW_MAP.sourceUrl });
    expect(load.preview.counts).toMatchObject({ changed: 1, removed: 1 });
    expect(load.preview.errors).toEqual([]);
    expect(load.preview.warnings).toEqual([
      '1 Georgia counties have no peak week, so their hunts show no rut: Worth',
      'Peak weeks not on the map in use: Nov 5 (a typo, or a new map)',
      'A new map: it replaces “Georgia DNR WRD and UGA: Peak deer movement (rut) map” as the map in use (the old one is kept and can be restored)',
    ]);
    await applyLoad(load.id, deps, STAFF);
    expect((await stores.rut.active())?.source.key).toBe('ga-dnr-2027');
    expect(await weekOf('Appling')).toBe('11-05');

    // Restoring the committed map's load makes it the map in use again.
    if (!original) throw new Error('no seed load');
    const restored = await restoreLoad(original.id, deps, STAFF);
    await applyLoad(restored.id, deps, STAFF);
    expect((await stores.rut.active())?.source.key).toBe('ga-dnr-dvc-2015');
    expect(await weekOf('Appling')).toBe('11-03');
  });

  it('takes the committed JSON format as an upload', async () => {
    await syncSeedLoads(deps, ['rut']);
    const text = rutMapText(withCounty(committed, 'Appling', '11-17'));
    const load = await stageUpload('rut', null, { name: 'rut-ga.json', bytes: bytes(text), fields: {} }, deps, STAFF);
    expect(load.preview.counts.changed).toBe(1);
  });

  it('refuses an upload it can’t read, and a county Georgia lacks', async () => {
    await syncSeedLoads(deps, ['rut']);
    const upload = (name: string, text: string, fields: object = NEW_MAP) =>
      stageUpload('rut', null, { name, bytes: bytes(text), fields }, deps, STAFF);
    await expect(upload('rut.pdf', 'x')).rejects.toThrow('Deer rut map takes .json or .csv files');
    await expect(upload('rut.json', '{')).rejects.toThrow("rut.json isn't valid JSON");
    await expect(upload('rut.json', '{"format":"x"}')).rejects.toThrow(/isn't a rut map/);
    await expect(upload('rut.csv', 'county,peak_start\nAppling,11-03', {})).rejects.toThrow(/key, name and DNR link/);
    await expect(upload('rut.csv', 'name,week\nAppling,11-03')).rejects.toThrow(/header/);
    await expect(
      upload('rut.csv', 'county,peak_start,low_sample\nAppling,Nov 3,\n,11-03,\nBacon,11-03,maybe'),
    ).rejects.toThrow(
      `The CSV has problems: line 2: "Nov 3" isn't a date (MM-DD); line 3: no county; line 4: low_sample "maybe" isn't yes or no`,
    );

    const load = await stageForm('rut', null, withCounty(committed, 'Appling', '11-03'), deps, STAFF);
    expect(load.preview.counts.changed).toBe(0);
    const atlantis = await stageForm(
      'rut',
      null,
      {
        ...committed,
        counties: [...committed.counties, { county: 'Atlantis', peak_start: '11-03', low_sample: false }],
      },
      deps,
      STAFF,
    );
    expect(atlantis.preview.errors).toEqual(["Atlantis isn't one of our Georgia counties"]);
    await expect(applyLoad(atlantis.id, deps, STAFF)).rejects.toBeInstanceOf(ValidationError);
  });

  it('reads M/D dates and yes/no flags from a CSV', () => {
    const map = rutFromCsv({
      name: 'rut.csv',
      ext: 'csv',
      bytes: bytes('"low_sample","county","peak_start"\nyes,"Clay",10/20\nno,Appling,11-3\n'),
      fields: NEW_MAP,
    });
    expect(map.counties).toEqual([
      { county: 'Clay', peak_start: '10-20', low_sample: true },
      { county: 'Appling', peak_start: '11-03', low_sample: false },
    ]);
    expect(map.source).toEqual({ key: 'ga-dnr-2027', name: 'DNR rut map 2027', url: NEW_MAP.sourceUrl });
  });

  describe('the monthly check', () => {
    const check = () => runChecks(deps, { keys: ['rut'], force: true, maxRequests: 40, now: () => NOW });
    const note = async () => (await stores.sourceChecks.get('rut'))?.note ?? null;
    const PDF = 'https://gadnrle.org/sites/default/files/wrd/pdf/research/Georgia-Rut-Map.pdf';

    beforeEach(async () => {
      await syncSeedLoads(deps, ['rut']);
    });

    it('watches the PDF, leaves a note when DNR replaces it, and never stages anything', async () => {
      // First look: nothing to compare with.
      expect((await check())[0]).toMatchObject({ outcome: 'unchanged', staged: [] });
      expect(heads).toEqual([`${PDF} -`]);

      // 304: the stored headers are kept.
      head = { notModified: true };
      expect((await check())[0]?.outcome).toBe('unchanged');
      expect(heads[1]).toBe(`${PDF} "a"`);

      // Same headers again.
      head = { notModified: false, etag: '"a"', lastModified: 'Mon, 05 Jan 2015 00:00:00 GMT', length: 1000 };
      expect((await check())[0]?.outcome).toBe('unchanged');
      expect(await note()).toBeNull();

      // A new file: a note for staff, nothing staged.
      head = { notModified: false, etag: '"b"', lastModified: 'Tue, 01 Sep 2026 00:00:00 GMT', length: 2000 };
      expect((await check())[0]).toMatchObject({ outcome: 'changed', staged: [] });
      expect(await note()).toMatch(/DNR replaced the rut map PDF/);
      expect((await stores.dataLoads.list('rut', { limit: 50 })).filter((l) => l.status === 'staged')).toEqual([]);

      // The note stays until something else changes.
      head = { notModified: true };
      await check();
      expect(await note()).toMatch(/DNR replaced the rut map PDF/);
    });

    it('has nothing to watch when the map in use names no PDF', async () => {
      const { pdf: _pdf, ...source } = committed.source;
      await stores.rut.replace({ ...committed, source: { ...source, key: 'no-pdf' } });
      expect((await check())[0]?.message).toBe('The map in use names no PDF to watch');
      expect(heads).toEqual([]);
    });

    it('rejects rut PDF URLs outside Georgia DNR and UGA domains without calling probes', async () => {
      expect(isAllowedRutPdfUrl('https://georgiawildlife.com/rut.pdf')).toBe(true);
      expect(isAllowedRutPdfUrl('https://sub.uga.edu/rut.pdf')).toBe(true);
      expect(isAllowedRutPdfUrl('https://gadnr.org/rut.pdf')).toBe(true);
      expect(isAllowedRutPdfUrl('https://gadnrle.org/sites/default/files/wrd/pdf/research/Georgia-Rut-Map.pdf')).toBe(
        true,
      );
      expect(isAllowedRutPdfUrl('http://georgiawildlife.com/rut.pdf')).toBe(false);
      expect(isAllowedRutPdfUrl('https://evil.example/rut.pdf')).toBe(false);

      await stores.rut.replace({
        ...committed,
        source: { ...committed.source, key: 'evil-pdf', pdf: 'https://evil.example/rut.pdf' },
      });
      const report = (await check())[0];
      expect(report?.outcome).toBe('failed');
      expect(heads).toEqual([]);
    });
  });
});
