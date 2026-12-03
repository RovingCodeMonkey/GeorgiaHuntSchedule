import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AuditActor, Stores } from '../../../src/domain/stores.js';
import type { ZoneMapSeed } from '../../../src/domain/zone-map.js';
import { createLogger } from '../../../src/lib/logger.js';
import { exportZoneMapSeeds, seedMissingZoneMaps } from '../../../src/services/seed.js';
import { memoryStores } from '../../helpers/stores.js';

const actor: AuditActor = { userId: 'u1', label: 'staff@example.org', requestId: null };

const bear = (season: number, northern: string[]): ZoneMapSeed => ({
  format: 1,
  seasonStartYear: season,
  source: { file: `${String(season)}.pdf`, page: 16 },
  zones: [
    { name: 'Northern', color: '#1c7ed6', locationName: 'Northern Zone (Bear)', counties: northern },
    { name: 'Central', color: '#f08c00', locationName: 'Central Zone (Bear)', counties: ['Twiggs', 'Bibb'] },
  ],
});

describe('zone map store', () => {
  let stores: Stores;

  beforeEach(() => {
    stores = memoryStores();
  });
  afterEach(async () => {
    await stores.close();
  });

  it('stores a year’s zones of one layer and reads them back in legend order', async () => {
    await stores.zoneMaps.replace('bear-zones', bear(2026, ['Rabun', 'DeKalb']));
    expect(await stores.zoneMaps.forSeason(2026)).toEqual([
      {
        layer: 'bear-zones',
        seed: {
          ...bear(2026, []),
          zones: [
            expect.objectContaining({ name: 'Northern', counties: ['DeKalb', 'Rabun'] }),
            expect.objectContaining({ name: 'Central', counties: ['Bibb', 'Twiggs'] }),
          ],
        },
      },
    ]);
    expect(await stores.zoneMaps.forSeason(2025)).toEqual([]);
    expect(await stores.zoneMaps.list()).toEqual([{ seasonStartYear: 2026, layer: 'bear-zones' }]);
  });

  it('replaces only that year and layer', async () => {
    await stores.zoneMaps.replace('bear-zones', bear(2025, ['Rabun']));
    await stores.zoneMaps.replace('bear-zones', bear(2026, ['Rabun']));
    await stores.zoneMaps.replace('bear-zones', bear(2026, ['Towns']));
    const [stored] = await stores.zoneMaps.forSeason(2026);
    expect(stored?.seed.zones[0]?.counties).toEqual(['Towns']);
    expect((await stores.zoneMaps.forSeason(2025))[0]?.seed.zones[0]?.counties).toEqual(['Rabun']);
  });

  it('uses the county lookup, matching names case-insensitively', async () => {
    await stores.lookups.create('county', 'Dekalb', actor);
    await stores.zoneMaps.replace('bear-zones', bear(2026, ['DeKalb']));
    const names = (await stores.lookups.list('county')).map((c) => c.name);
    expect(names.filter((n) => n.toLowerCase() === 'dekalb')).toEqual(['Dekalb']);
    expect((await stores.zoneMaps.forSeason(2026))[0]?.seed.zones[0]?.counties).toEqual(['Dekalb']);
  });

  it('refuses a county in two zones of one map, keeping what was stored', async () => {
    await stores.zoneMaps.replace('bear-zones', bear(2026, ['Rabun']));
    await expect(stores.zoneMaps.replace('bear-zones', bear(2026, ['bibb']))).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
    expect((await stores.zoneMaps.forSeason(2026))[0]?.seed.zones[0]?.counties).toEqual(['Rabun']);
  });

  it('follows county merges, and a county in a zone cannot be deleted', async () => {
    await stores.zoneMaps.replace('bear-zones', bear(2026, ['Rabun']));
    const byName = new Map((await stores.lookups.list('county')).map((c) => [c.name, c.id]));
    const rabun = byName.get('Rabun') ?? 0;
    await expect(stores.lookups.remove('county', rabun, actor)).rejects.toMatchObject({ code: 'CONFLICT' });

    const typo = await stores.lookups.create('county', 'Rabbun', actor);
    await stores.lookups.merge('county', rabun, typo.id, actor);
    expect((await stores.zoneMaps.forSeason(2026))[0]?.seed.zones[0]?.counties).toEqual(['Rabbun']);
  });

  it('loads committed zone maps the database lacks, and exports them again', async () => {
    const files = new Map([['bear-zones', new Map([[2026, bear(2026, ['Rabun'])]])]]);
    const written: string[] = [];
    const seeds = {
      read: (layer: string) => Promise.resolve(files.get(layer) ?? new Map<number, ZoneMapSeed>()),
      write: (layer: string, seed: ZoneMapSeed) => {
        written.push(`${layer}-${String(seed.seasonStartYear)}`);
        return Promise.resolve(layer);
      },
    };
    const logger = createLogger('error');
    expect(await seedMissingZoneMaps(stores, seeds, ['deer-zones', 'bear-zones'], logger)).toBe(1);
    // Already stored: left alone.
    await stores.zoneMaps.replace('bear-zones', bear(2026, ['Towns']));
    expect(await seedMissingZoneMaps(stores, seeds, ['bear-zones'], logger)).toBe(0);
    expect((await stores.zoneMaps.forSeason(2026))[0]?.seed.zones[0]?.counties).toEqual(['Towns']);

    await exportZoneMapSeeds(stores, seeds);
    expect(written).toEqual(['bear-zones-2026']);
  });
});
