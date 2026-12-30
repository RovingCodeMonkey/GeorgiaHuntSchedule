import { describe, expect, it } from 'vitest';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import type { DocumentSource } from '../../src/domain/document.js';
import { createLogger } from '../../src/lib/logger.js';
import { bookletSeedOf, seedBooklets } from '../../src/services/booklet.js';
import { importBooklet } from '../../src/services/import-booklet.js';
import { loadPages, range } from '../helpers/fixtures.js';
import { memoryStores } from '../helpers/stores.js';

/**
 * The first 20 pages of the 2025 booklet with page 19 left blank: it extracts, but the migratory
 * bird seasons are missing, so verification fails.
 */
const fixturePages = loadPages(range(1, 20), '2025').map((page) => (page.page === 19 ? { ...page, items: [] } : page));
const partialBooklet: DocumentSource = {
  pageCount: fixturePages.length,
  pages: () => Promise.resolve(fixturePages),
  subset: () => Promise.resolve(new Uint8Array()),
};

const file = { name: 'partial.pdf', bytes: new Uint8Array([1, 2, 3]) };
const opts = {
  triageMode: 'heuristic',
  useLlm: false,
  pagesPerChunk: 5,
  concurrency: 1,
} as const;

function deps() {
  return { profile: georgiaProfile, llm: null, stores: memoryStores(), logger: createLogger('error') };
}

describe('importBooklet', () => {
  it('stores nothing from a booklet that fails verification', async () => {
    const d = deps();
    const { verification, summary } = await importBooklet(partialBooklet, file, d, opts);
    expect(verification.passed).toBe(false);
    expect(verification.checks.filter((c) => !c.passed).map((c) => c.name)).toEqual(['Statewide seasons found']);
    expect(summary).toBeNull();
    expect(await d.stores.hunts.listImports()).toEqual([]);
  });

  it('stores it anyway when forced, and logs how long everyone else’s saves had to wait', async () => {
    const lines: Record<string, unknown>[] = [];
    const logger = {
      ...createLogger('error'),
      info: (_: string, data?: Record<string, unknown>) => lines.push(data ?? {}),
    };
    const d = { ...deps(), logger };
    const { verification, summary } = await importBooklet(partialBooklet, file, d, opts, true);
    expect(lines.at(-1)).toMatchObject({ seasonStartYear: 2025, forced: true, lockedMs: expect.any(Number) as number });
    expect(verification.passed).toBe(false);
    expect(summary).not.toBeNull();
    expect((await d.stores.hunts.listImports()).map((i) => i.seasonStartYear)).toEqual([2025]);
  });

  it('keeps its own excerpts at the next start-up, until the committed file changes', async () => {
    const d = deps();
    await importBooklet(partialBooklet, file, d, opts, true);
    const imported = await bookletSeedOf(d.stores, 2025);
    if (!imported) throw new Error('no excerpts stored');
    const folder = {
      hash: 'h1',
      seasons: () => Promise.resolve([2025]),
      read: () => Promise.resolve({ seed: { ...imported, excerpts: [], links: [] }, sha256: folder.hash }),
      write: () => Promise.resolve(''),
    };
    expect((await seedBooklets(d.stores, folder, d.logger)).loaded).toEqual([2025]);

    await importBooklet(partialBooklet, file, d, opts, true);
    expect((await seedBooklets(d.stores, folder, d.logger)).loaded).toEqual([]);
    expect(await bookletSeedOf(d.stores, 2025)).toEqual(imported);

    folder.hash = 'h2';
    expect((await seedBooklets(d.stores, folder, d.logger)).loaded).toEqual([2025]);
  });
});
