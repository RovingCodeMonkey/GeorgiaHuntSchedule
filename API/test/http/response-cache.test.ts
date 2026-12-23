import { describe, expect, it } from 'vitest';
import { whileUnchanged } from '../../src/services/hunt-lists.js';
import { stableJson } from '../../src/lib/stable-json.js';
import { ResponseCache, UNUSED_MS, type CacheEntry } from '../../src/http/response-cache.js';

const HOUR = 60 * 60 * 1000;

/** A cache over a version and a clock the test sets, counting how often each answer is worked out. */
function setup(searchBytes = 1024 * 1024) {
  const world = { version: 'v1', now: 0, builds: 0 };
  const cache = new ResponseCache({
    version: () => Promise.resolve(world.version),
    searchBytes,
    now: () => world.now,
  });
  const ask = async (entry: CacheEntry, answer: unknown = entry.key): Promise<string> => {
    const { state } = await cache.answer(entry, () => {
      world.builds += 1;
      return Promise.resolve({ answer });
    });
    return state;
  };
  return { world, cache, ask };
}
const search = (key: string): CacheEntry => ({ part: 'searches', key });
const long = (key: string, known = true): CacheEntry => ({ part: 'long', key, known: () => Promise.resolve(known) });

describe('ResponseCache', () => {
  it('stores a search the second time it is asked for within a day', async () => {
    const { world, cache, ask } = setup();
    expect(await ask(search('deer'))).toBe('miss');
    expect(cache.size.searches).toBe(0);
    expect(await ask(search('deer'))).toBe('miss');
    expect(await ask(search('deer'))).toBe('hit');
    expect(world.builds).toBe(2);

    expect(await ask(search('bear'))).toBe('miss');
    world.now += UNUSED_MS;
    expect(await ask(search('bear'))).toBe('miss');
    expect(cache.size.searches).toBe(0);
  });

  it('drops the search unused longest when full, and one unused for 24 hours', async () => {
    // Room for two entries of about 340 bytes.
    const { world, cache, ask } = setup(800);
    for (const key of ['a', 'b']) for (let i = 0; i < 2; i++) await ask(search(key));
    world.now += HOUR;
    expect(await ask(search('a'))).toBe('hit');
    for (let i = 0; i < 2; i++) await ask(search('c'));
    expect(cache.size.searches).toBe(2);
    expect(cache.size.searchBytes).toBeLessThanOrEqual(800);
    expect(await ask(search('a'))).toBe('hit');
    expect(await ask(search('b'))).toBe('miss');

    const day = setup();
    for (let i = 0; i < 2; i++) await day.ask(search('a'));
    day.world.now += 23 * HOUR;
    expect(await day.ask(search('a'))).toBe('hit');
    day.world.now += 23 * HOUR;
    expect(await day.ask(search('a'))).toBe('hit');
    day.world.now += UNUSED_MS;
    await day.ask(search('other'));
    expect(day.cache.size).toMatchObject({ searches: 0, searchBytes: 0 });
  });

  it('keeps the long part at once and unused, but only keys on its fixed list', async () => {
    const { world, cache, ask } = setup();
    expect(await ask(long('filters:2026'))).toBe('miss');
    world.now += 10 * UNUSED_MS;
    expect(await ask(long('filters:2026'))).toBe('hit');
    // A made-up year counts as a search: the first time it isn't kept at all.
    expect(await ask(long('filters:1901', false))).toBe('miss');
    expect(cache.size).toMatchObject({ long: 1, searches: 0 });
  });

  it('empties both parts when the data changes, and stores a popular search again at once', async () => {
    const { world, cache, ask } = setup();
    await ask(long('rut'));
    for (let i = 0; i < 2; i++) await ask(search('deer'));
    expect(cache.size).toMatchObject({ long: 1, searches: 1 });
    world.version = 'v2';
    expect(await ask(search('deer'))).toBe('miss');
    expect(cache.size).toMatchObject({ long: 0, searches: 1 });
    expect(await ask(long('rut'))).toBe('miss');
  });

  it('never stores an answer the data changed under, nor lets a later request wait for it', async () => {
    const { world, cache, ask } = setup();
    let finish: (value: unknown) => void = () => undefined;
    const slow = cache.answer(long('rut'), () => new Promise((resolve) => (finish = resolve)));
    await new Promise((resolve) => setImmediate(resolve));
    world.version = 'v2';
    expect(await ask(long('rut'), 'new')).toBe('miss');
    finish({ answer: 'old' });
    await slow;
    const { body, state } = await cache.answer(long('rut'), () => Promise.reject(new Error('not needed')));
    expect(state).toBe('hit');
    expect(body.etag).not.toBe((await slow).body.etag);
  });

  it('works an answer out once for ten requests at the same time, and keeps it', async () => {
    const { world, ask } = setup();
    const states = await Promise.all(Array.from({ length: 10 }, () => ask(search('deer'))));
    expect(world.builds).toBe(1);
    expect(states.filter((s) => s === 'miss')).toHaveLength(1);
    expect(await ask(search('deer'))).toBe('hit');
  });

  it('passes a failure on to everyone waiting and stores nothing', async () => {
    const { cache } = setup();
    const fail = () => cache.answer(long('rut'), () => Promise.reject(new Error('no such land')));
    const results = await Promise.allSettled([fail(), fail()]);
    expect(results.map((r) => r.status)).toEqual(['rejected', 'rejected']);
    expect(cache.size.long).toBe(0);
  });

  it('keeps no searches with no room for them (SEARCH_CACHE_MB=0), but still the long part', async () => {
    const { ask } = setup(0);
    for (let i = 0; i < 3; i++) expect(await ask(search('deer'))).toBe('skip');
    await ask(long('rut'));
    expect(await ask(long('rut'))).toBe('hit');
  });
});

describe('values shared by many searches', () => {
  it('keeps a list the first time, within the same room as answers, and drops it when unused', async () => {
    const { world, cache, ask } = setup(800);
    const list = (key: string, size = 40): Promise<string> =>
      cache.keepWhileUsed(
        key,
        () => {
          world.builds += 1;
          return Promise.resolve(key);
        },
        () => size,
      );
    await list('deer');
    expect(await list('deer')).toBe('deer');
    expect(world.builds).toBe(1);
    expect(cache.size).toMatchObject({ searches: 1, searchBytes: 340 });
    for (let i = 0; i < 2; i++) await ask(search('a'));
    await list('bear');
    // Room for two: the deer list was unused longest.
    expect(cache.size.searches).toBe(2);
    await list('deer');
    expect(world.builds).toBe(5);
    world.now += UNUSED_MS;
    await list('turkey');
    expect(cache.size.searches).toBe(1);

    const off = setup(0);
    await off.cache.keepWhileUsed(
      'deer',
      () => Promise.resolve(1),
      () => 1,
    );
    expect(off.cache.size.searches).toBe(0);
  });

  it('makes a kept value once for everyone waiting, and again after the data changes', async () => {
    const { world, cache } = setup();
    const facts = (): Promise<number> =>
      cache.keep('facts', async () => {
        world.builds += 1;
        await Promise.resolve();
        return world.builds;
      });
    expect(await Promise.all([facts(), facts(), facts()])).toEqual([1, 1, 1]);
    world.now += 10 * UNUSED_MS;
    expect(await facts()).toBe(1);
    world.version = 'v2';
    expect(await facts()).toBe(2);
  });

  it('drops an answer put together while the data changed', async () => {
    const { world, cache } = setup();
    expect(await whileUnchanged(cache, () => Promise.resolve('same'))).toBe('same');
    const mixed = await whileUnchanged(cache, () => {
      world.version = 'v2';
      return Promise.resolve('mixed');
    });
    expect(mixed).toBeNull();
  });
});

describe('stableJson', () => {
  it('ignores the order of keys, not of lists', () => {
    expect(stableJson({ b: [{ d: 1, c: 2 }], a: 1 })).toBe(stableJson({ a: 1, b: [{ c: 2, d: 1 }] }));
    expect(stableJson([1, 2])).not.toBe(stableJson([2, 1]));
  });
});
