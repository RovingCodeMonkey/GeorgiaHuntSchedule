import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AuditActor, Stores } from '../../../src/domain/stores.js';
import { seedHunts } from '../../helpers/hunt-fixture.js';
import { memoryStores } from '../../helpers/stores.js';

const actor: AuditActor = { userId: 'u1', label: 'staff@example.org', requestId: null };

describe('SqliteLookupStore', () => {
  let stores: Stores;
  beforeEach(async () => {
    stores = memoryStores();
    await seedHunts(stores);
  });
  afterEach(async () => {
    await stores.close();
  });

  const entry = async (kind: 'animal' | 'county', name: string) => {
    const found = (await stores.lookups.list(kind)).find((e) => e.name === name);
    if (!found) throw new Error(`no ${kind} ${name}`);
    return found;
  };

  it('lists entries with how many hunts and public lands use them', async () => {
    expect(await entry('animal', 'Deer')).toMatchObject({ hunts: 5, publicLands: 2 });
    expect(await entry('county', 'Bibb')).toMatchObject({ hunts: 1, publicLands: 0 });
  });

  it('creates names that are new ignoring case', async () => {
    const created = await stores.lookups.create('animal', '  Feral   Hog ', actor);
    expect(created).toMatchObject({ name: 'Feral Hog', hunts: 0, publicLands: 0 });
    await expect(stores.lookups.create('animal', 'feral hog', actor)).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('renames everywhere the entry is used', async () => {
    const deer = await entry('animal', 'Deer');
    await stores.lookups.rename('animal', deer.id, 'White-tailed Deer', actor);
    expect((await stores.hunts.searchHunts({ animals: ['White-tailed Deer'] })).total).toBe(5);
    await expect(stores.lookups.rename('animal', deer.id, 'bear', actor)).rejects.toMatchObject({ code: 'CONFLICT' });
    // Changing only the case of its own name is fine.
    await stores.lookups.rename('animal', deer.id, 'white-tailed deer', actor);
  });

  it('merges two spellings: hunts and land links move, the old entry goes, hunts must be reloaded', async () => {
    const deer = await entry('animal', 'Deer');
    const bear = await entry('animal', 'Bear');
    const bearHunt = (await stores.hunts.searchHunts({ animals: ['Bear'] })).hunts[0];

    const merged = await stores.lookups.merge('animal', bear.id, deer.id, actor);
    expect(merged).toMatchObject({ id: deer.id, hunts: 6 });
    expect((await stores.lookups.list('animal')).map((e) => e.name)).not.toContain('Bear');
    expect((await stores.hunts.getHunt(bearHunt?.id ?? 0))?.version).toBe(2);

    const { entries } = await stores.audit.list({ entity: 'animal' });
    expect(entries[0]).toMatchObject({ action: 'animal.merge', entityId: String(bear.id) });
  });

  it('merges counties linked to the same hunt without duplicating the link', async () => {
    const bibb = await entry('county', 'Bibb');
    const jones = await stores.lookups.create('county', 'Jones', actor);
    await stores.lookups.merge('county', bibb.id, jones.id, actor);
    const hunt = (
      await stores.hunts.searchHunts({
        locationNames: ['Near WMA'],
        animals: ['Deer'],
        weaponTypes: ['Archery'],
        seasonStartYears: [2026],
      })
    ).hunts[0];
    expect(hunt?.counties).toEqual(['Jones']);
  });

  it('deletes only unused entries', async () => {
    const deer = await entry('animal', 'Deer');
    await expect(stores.lookups.remove('animal', deer.id, actor)).rejects.toMatchObject({ code: 'CONFLICT' });
    const spare = await stores.lookups.create('zone', 'Purple', actor);
    await stores.lookups.remove('zone', spare.id, actor);
    expect((await stores.lookups.list('zone')).map((z) => z.name)).not.toContain('Purple');
    await expect(stores.lookups.remove('zone', spare.id, actor)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});
