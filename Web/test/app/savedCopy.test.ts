import { hashKey, QueryObserver, type QueryClient } from '@tanstack/react-query';
import { persistQueryClientRestore, persistQueryClientSave } from '@tanstack/react-query-persist-client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkedVersion, forgetVersion, heardVersion, nextRequest } from '../../src/api/dataVersion';
import { createQueryClient } from '../../src/app/providers';
import { PERSIST_MAX_AGE, SEARCH_MAX_AGE } from '../../src/app/queryPersist';
import {
  COPY_KEY,
  MAX_SAVED_SEARCHES,
  OUTLINES_HASH,
  OUTLINES_KEY,
  savedCopyOptions,
  type SavedCopy,
} from '../../src/app/savedCopy';

/** The browser's database: what goes in and comes out is a copy, as in IndexedDB. */
const disk = vi.hoisted(() => ({
  records: new Map<string, unknown>(),
  writes: [] as string[],
  full: false,
  refused: 0,
}));
vi.mock('idb-keyval', () => {
  /** One write: nothing is on the disk until it is committed. */
  const write = () => {
    const entries: [string, unknown][] = [];
    let done: Promise<void> = Promise.reject(new Error('The page closed before the write was committed'));
    done.catch(() => undefined);
    const transaction = {
      commit: () => {
        if (disk.full) {
          disk.refused++;
          done = Promise.reject(new Error('QuotaExceededError'));
          return;
        }
        for (const [key, value] of entries) {
          disk.records.set(key, value);
          disk.writes.push(key);
        }
        done = Promise.resolve();
      },
      finished: () => done,
    };
    return { put: (value: unknown, key: string) => entries.push([key, structuredClone(value)]), transaction };
  };
  return {
    createStore: () => (_mode: string, use: (store: ReturnType<typeof write>) => unknown) => use(write()),
    promisifyRequest: (transaction: ReturnType<typeof write>['transaction']) => transaction.finished(),
    getMany: (keys: string[]) => Promise.resolve(keys.map((key) => structuredClone(disk.records.get(key)))),
    delMany: (keys: string[]) => {
      for (const key of keys) disk.records.delete(key);
      return Promise.resolve();
    },
  };
});

const OUTLINES = ['public-land', 'outlines'];
const search = (n: number): readonly unknown[] => ['hunts', 'anon', { season: ['2026'], offset: n }];
const DAY = 24 * 60 * 60 * 1000;

/** One visit: a page with its own memory, over the same disk. */
function visit(): {
  client: QueryClient;
  restore: () => Promise<void>;
  save: (done?: () => void) => Promise<void>;
  putAway: () => void;
} {
  forgetVersion();
  const client = createQueryClient({ retry: false, keepPublic: true });
  // Only this page is put away: the other visits' pages share the test's one document.
  const listen = vi.spyOn(document, 'addEventListener').mockImplementation(() => undefined);
  const options = { ...savedCopyOptions(client), queryClient: client };
  const onVisibility = listen.mock.calls.find(([type]) => type === 'visibilitychange')?.[1] as () => void;
  listen.mockRestore();
  const putAway = (): void => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
    onVisibility();
  };
  return {
    client,
    putAway,
    restore: () => persistQueryClientRestore(options),
    save: async (done) => {
      const before = disk.writes.length;
      await persistQueryClientSave(options);
      // At once, not a second later.
      putAway();
      await vi.waitFor(
        done ??
          (() => {
            expect(disk.writes.length).toBeGreaterThan(before);
          }),
        { timeout: 5000 },
      );
    },
  };
}
const saved = (): SavedCopy => disk.records.get(COPY_KEY) as SavedCopy;
const savedHashes = (): string[] => saved().clientState.queries.map((q) => q.queryHash);

describe('the saved copy of public answers', () => {
  beforeEach(() => {
    disk.records.clear();
    disk.writes.length = 0;
    disk.full = false;
    disk.refused = 0;
    vi.useFakeTimers({ toFake: ['Date'] });
  });
  afterEach(() => {
    vi.useRealTimers();
    Reflect.deleteProperty(document, 'visibilityState');
    forgetVersion();
  });

  it('comes back on the next visit with the version it belongs to', async () => {
    const first = visit();
    heardVersion('v1', nextRequest());
    first.client.setQueryData(['filters', 'all'], { seasons: [2026] });
    first.client.setQueryData(OUTLINES, { lands: [1] });
    await first.save();

    const second = visit();
    await second.restore();
    expect(checkedVersion()).toBe('v1');
    expect(second.client.getQueryData(['filters', 'all'])).toEqual({ seasons: [2026] });
    expect(second.client.getQueryData(OUTLINES)).toEqual({ lands: [1] });
    expect(second.client.getQueryState(OUTLINES)?.isInvalidated).toBe(false);
  });

  it('writes the outlines only when they change', async () => {
    const first = visit();
    first.client.setQueryData(OUTLINES, { lands: [1] });
    await first.save();
    expect(disk.writes).toEqual([OUTLINES_KEY, COPY_KEY]);
    expect(JSON.stringify(saved())).not.toContain('lands');

    first.client.setQueryData(search(1), { total: 1 });
    await first.save();
    // The same shapes fetched again after a hunt edit.
    first.client.setQueryData(OUTLINES, { lands: [1] });
    await first.save();
    expect(disk.writes.slice(2)).toEqual([COPY_KEY, COPY_KEY]);

    const second = visit();
    await second.restore();
    second.client.setQueryData(search(2), { total: 2 });
    await second.save();
    expect(disk.writes.slice(4)).toEqual([COPY_KEY]);
    second.client.setQueryData(OUTLINES, { lands: [1, 2] });
    await second.save();
    expect(disk.writes.slice(5)).toEqual([OUTLINES_KEY, COPY_KEY]);
  });

  it('shows outlines another tab saved, but asks for them again', async () => {
    const one = visit();
    one.client.setQueryData(OUTLINES, { lands: [1] });
    await one.save();
    vi.setSystemTime(Date.now() + 1000);
    const two = visit();
    two.client.setQueryData(OUTLINES, { lands: [1, 2] });
    await two.save();
    one.client.setQueryData(search(1), { total: 1 });
    await one.save();

    const next = visit();
    await next.restore();
    expect(next.client.getQueryData(OUTLINES)).toEqual({ lands: [1, 2] });
    expect(next.client.getQueryState(OUTLINES)?.isInvalidated).toBe(true);
  });

  it('keeps reference data for 90 days after it was last used, and searches for 7', async () => {
    const start = Date.now();
    const first = visit();
    first.client.setQueryData(['filters', 'all'], { seasons: [2026] });
    first.client.setQueryData(search(1), { total: 1 });
    await first.save();

    const visitAfter = async (ms: number): Promise<QueryClient> => {
      vi.setSystemTime(start + ms);
      const later = visit();
      await later.restore();
      return later.client;
    };
    const within = await visitAfter(SEARCH_MAX_AGE - DAY);
    expect(within.getQueryData(search(1))).toBeDefined();
    const after = await visitAfter(SEARCH_MAX_AGE + DAY);
    expect(after.getQueryData(search(1))).toBeUndefined();
    expect(after.getQueryData(['filters', 'all'])).toBeDefined();
    const muchLater = await visitAfter(PERSIST_MAX_AGE + DAY);
    expect(muchLater.getQueryData(['filters', 'all'])).toBeUndefined();
  });

  it('keeps a search that was only opened again, as its time of use is saved when the page is put away', async () => {
    const start = Date.now();
    const first = visit();
    first.client.setQueryData(search(1), { total: 1 });
    await first.save();

    vi.setSystemTime(start + 5 * DAY);
    const second = visit();
    await second.restore();
    const stop = new QueryObserver(second.client, { queryKey: search(1), enabled: false }).subscribe(() => undefined);
    stop();
    const before = disk.writes.length;
    second.putAway();
    await vi.waitFor(() => {
      expect(disk.writes.length).toBeGreaterThan(before);
    });

    vi.setSystemTime(start + 10 * DAY);
    const third = visit();
    await third.restore();
    expect(third.client.getQueryData(search(1))).toEqual({ total: 1 });
  });

  it('is not replaced by a page put away before it has read the copy', async () => {
    const first = visit();
    first.client.setQueryData(['rut'], {});
    await first.save();
    const before = disk.writes.length;
    const second = visit();
    second.client.setQueryData(['filters', 'all'], {});
    second.putAway();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(disk.writes.length).toBe(before);
    expect(savedHashes()).toEqual([JSON.stringify(['rut'])]);
  });

  it('saves nothing of a form waiting for a connection', async () => {
    const page = visit();
    page.client.setQueryData(['rut'], {});
    const form = page.client.getMutationCache().build(page.client, { mutationKey: ['invite'] });
    form.state = { ...form.state, isPaused: true, variables: { email: 'ann@example.org' } };
    await page.save();
    expect(saved().clientState.mutations).toEqual([]);
    expect(JSON.stringify([...disk.records])).not.toContain('ann@');
  });

  it('saves only the searches used most recently', async () => {
    const page = visit();
    for (let i = 0; i < MAX_SAVED_SEARCHES + 10; i++) {
      page.client.setQueryData(search(i), { total: i });
      vi.setSystemTime(Date.now() + 1000);
    }
    page.client.setQueryData(['rut'], {});
    await page.save();
    const hashes = savedHashes();
    expect(hashes).toHaveLength(MAX_SAVED_SEARCHES + 1);
    expect(hashes).toContain(JSON.stringify(['rut']));
    expect(hashes).not.toContain(hashKey(search(9)));
    expect(hashes).toContain(hashKey(search(10)));
  });

  it('writes nothing about who is signed in, not even that a search was used', async () => {
    const page = visit();
    const personal = ['hunts', 'signed-in', { season: ['2026'], marks: ['going'] }];
    const stop = page.client.getQueryCache().build(page.client, { queryKey: personal });
    page.client.setQueryData(personal, { total: 3 });
    page.client.getQueryCache().notify({ type: 'observerRemoved', query: stop, observer: undefined as never });
    page.client.setQueryData(['me'], { user: { email: 'ann@example.org' } });
    page.client.setQueryData(['marks'], [{ hunt_id: 1 }]);
    page.client.setQueryData(['rut'], {});
    await page.save();
    const written = JSON.stringify([...disk.records]);
    expect(savedHashes()).toEqual([JSON.stringify(['rut'])]);
    expect(written).not.toMatch(/signed-in|going|ann@|hunt_id/);
  });

  it("removes another build's copy, but nothing else kept in the browser", async () => {
    const page = visit();
    page.client.setQueryData(OUTLINES, { lands: [1] });
    await page.save();
    disk.records.set(COPY_KEY, { ...saved(), buster: 'an older build' });
    disk.records.set('a-check-in-waiting-to-be-sent', { at: 1 });
    const next = visit();
    await next.restore();
    expect(next.client.getQueryData(OUTLINES)).toBeUndefined();
    expect(checkedVersion()).toBeNull();
    expect([...disk.records.keys()]).toEqual(['a-check-in-waiting-to-be-sent']);
  });

  it('goes on without a copy when the disk is full, and saves the outlines once there is room', async () => {
    const page = visit();
    page.client.setQueryData(OUTLINES, { lands: [1] });
    disk.full = true;
    await page.save(() => {
      expect(disk.refused).toBe(1);
    });
    disk.full = false;
    await page.save();
    expect(disk.writes).toEqual([OUTLINES_KEY, COPY_KEY]);
  });

  it('knows the outlines by the key the page uses', () => {
    const { client } = visit();
    client.setQueryData(OUTLINES, {});
    expect(client.getQueryCache().get(OUTLINES_HASH)).toBeDefined();
  });
});
