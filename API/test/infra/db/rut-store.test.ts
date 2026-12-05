import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { RutSeed } from '../../../src/domain/rut.js';
import type { AuditActor, Stores } from '../../../src/domain/stores.js';
import { readRutMap } from '../../../src/infra/data/rut-files.js';
import { readCountyShapes } from '../../../src/infra/data/zone-map-files.js';
import { createLogger } from '../../../src/lib/logger.js';
import { exportRutSeed, seedMissingRut } from '../../../src/services/seed.js';
import { memoryStores } from '../../helpers/stores.js';

const actor: AuditActor = { userId: 'u1', label: 'staff@example.org', requestId: null };

const map = (key: string, counties: RutSeed['counties']): RutSeed => ({
  format: 'ga-hunts/rut/v1',
  source: { key, name: 'Rut map', url: 'https://georgiawildlife.com/rut-map', method: 'Collisions' },
  counties,
});
const jones = { county: 'Jones', peak_start: '11-03', low_sample: false };
const clay = { county: 'Clay', peak_start: '10-20', low_sample: true };

describe('rut store', () => {
  let stores: Stores;
  beforeEach(() => {
    stores = memoryStores();
  });
  afterEach(async () => {
    await stores.close();
  });

  it('stores a map and reads it back, counties sorted, source kept whole', async () => {
    expect(await stores.rut.active()).toBeNull();
    await stores.rut.replace(map('a', [jones, clay]));
    expect(await stores.rut.active()).toEqual(map('a', [clay, jones]));
    expect(await stores.rut.keys()).toEqual(['a']);
  });

  it('replaces a map with the same key, and uses the latest imported', async () => {
    await stores.rut.replace(map('a', [jones]));
    await stores.rut.replace(map('a', [{ ...jones, peak_start: '11-10' }]));
    expect((await stores.rut.active())?.counties).toEqual([{ ...jones, peak_start: '11-10' }]);
    await stores.rut.replace(map('b', [clay]));
    expect((await stores.rut.active())?.source.key).toBe('b');
    expect(await stores.rut.keys()).toEqual(['a', 'b']);
  });

  it('uses the county lookup, matching names case-insensitively', async () => {
    await stores.lookups.create('county', 'Dekalb', actor);
    await stores.rut.replace(map('a', [{ county: 'DeKalb', peak_start: '11-03', low_sample: false }]));
    expect((await stores.lookups.list('county')).filter((c) => c.name.toLowerCase() === 'dekalb')).toHaveLength(1);
    expect((await stores.rut.active())?.counties[0]?.county).toBe('Dekalb');
  });

  it('follows county merges, keeping the target’s week, and a county with rut data cannot be deleted', async () => {
    await stores.rut.replace(map('a', [jones, clay]));
    const byName = new Map((await stores.lookups.list('county')).map((c) => [c.name, c.id]));
    const jonesId = byName.get('Jones') ?? 0;
    await expect(stores.lookups.remove('county', jonesId, actor)).rejects.toMatchObject({
      code: 'CONFLICT',
      message: expect.stringContaining('rut maps') as string,
    });

    const typo = await stores.lookups.create('county', 'Joness', actor);
    await stores.lookups.merge('county', jonesId, typo.id, actor);
    expect((await stores.rut.active())?.counties).toEqual([clay, { ...jones, county: 'Joness' }]);

    // Both have a week: the target's stays.
    await stores.lookups.merge('county', typo.id, byName.get('Clay') ?? 0, actor);
    expect((await stores.rut.active())?.counties).toEqual([clay]);
  });

  it('loads the committed map once, leaves a stored one alone, and exports it', async () => {
    const written: RutSeed[] = [];
    const seeds = {
      read: () => Promise.resolve(map('a', [jones])),
      write: (seed: RutSeed) => {
        written.push(seed);
        return Promise.resolve('rut-ga.json');
      },
    };
    const logger = createLogger('error');
    expect(await seedMissingRut(stores, seeds, logger)).toBe(true);
    await stores.rut.replace(map('a', [{ ...jones, peak_start: '11-10' }])); // a staff fix
    expect(await seedMissingRut(stores, seeds, logger)).toBe(false);
    expect(await exportRutSeed(stores, seeds)).toBe('rut-ga.json');
    expect(written[0]?.counties).toEqual([{ ...jones, peak_start: '11-10' }]);
  });
});

describe('committed rut map (seed/rut-ga.json)', () => {
  it('names each of Georgia’s 159 counties once, as the county outlines spell them', async () => {
    const seed = await readRutMap('seed');
    const outlines = await readCountyShapes('seed');
    const names = new Set(outlines?.features.map((f) => f.properties.name));
    expect(seed?.counties).toHaveLength(159);
    expect(seed?.counties.filter((c) => !names.has(c.county)).map((c) => c.county)).toEqual([]);
    expect(seed?.counties.filter((c) => c.low_sample).map((c) => c.county)).toEqual([
      'Clay',
      'Quitman',
      'Randolph',
      'Stewart',
    ]);
    expect(new Set(seed?.counties.map((c) => c.peak_start)).size).toBe(11); // DNR's 11 weeks, Oct 13 to Dec 22
  });
});
