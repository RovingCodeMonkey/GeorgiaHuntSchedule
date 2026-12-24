/**
 * The seed files of what staff applied, kept in the source archive (`seeds/<file>`), from where
 * `.github/workflows/seed-sync.yml` brings them into `API/seed/`. Written after every apply and alias
 * change. The change is stored by then, so a failure here is logged and never undoes it; the nightly
 * run (`services/housekeeping.ts`) writes whatever is missing or out of date.
 *
 * What came from `API/seed/` is saved only over a file that is here already: else the older one would keep asking to
 * replace it in git.
 */
import { SOURCE_KEYS, type SourceKey, type StoredDataLoad } from '../../domain/data-sources.js';
import { PLACE_ALIASES_FILE, placeAliasText } from '../place-aliases.js';
import { adapterOf } from './registry.js';
import type { DataSourceDeps, SeedFiles, SeedFileText } from './types.js';

export type SavedSeeds = Record<'written' | 'unchanged' | 'failed', number>;

/** One at a time: two sources can share a file, and the later write must hold both. */
let last: Promise<unknown> = Promise.resolve();

/** How long staff wait for S3; a slower save goes on by itself. */
const PATIENCE_MS = 3_000;

/** Waits for a save, but not for a slow one: the change itself is stored already. */
export async function briefly(saving: Promise<SavedSeeds>, patienceMs = PATIENCE_MS): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  const enough = new Promise<void>((done) => {
    timer = setTimeout(done, patienceMs);
  });
  await Promise.race([saving, enough]);
  clearTimeout(timer);
}

/** Saves the files of the load applied for that source and season. Never throws. */
export function saveSeeds(key: SourceKey, season: number | null, deps: DataSourceDeps): Promise<SavedSeeds> {
  return save(key, () => appliedFiles(key, season, deps), deps);
}

/** Saves staff's place aliases (no file while they never made one). Never throws. */
export function saveAliasSeed(deps: DataSourceDeps): Promise<SavedSeeds> {
  const files = async (): Promise<SeedFileText[]> => {
    const aliases = await deps.stores.aliases.list();
    if (aliases.length === 0 && !(await deps.archive?.getSeed(PLACE_ALIASES_FILE))) return [];
    return [{ name: PLACE_ALIASES_FILE, text: placeAliasText(aliases) }];
  };
  return save('place-aliases', files, deps);
}

/** Every seed file of a load, in its source's `seedFileLabels` order. */
export async function seedFilesOfLoad(load: StoredDataLoad, deps: DataSourceDeps): Promise<readonly SeedFileText[]> {
  const files = await adapterOf(load.sourceKey).seedFile(
    load.input,
    load.seasonStartYear,
    { sourceUrl: load.sourceUrl, createdAt: load.createdAt },
    deps,
  );
  return isList(files) ? files : [files];
}

function isList(files: SeedFiles): files is readonly SeedFileText[] {
  return Array.isArray(files);
}

/** Every file again, writing those that differ from the archive's: the nightly retry. */
export async function saveAllSeeds(deps: DataSourceDeps, signal: AbortSignal): Promise<SavedSeeds> {
  const total: SavedSeeds = { written: 0, unchanged: 0, failed: 0 };
  const add = (saved: SavedSeeds): void => {
    total.written += saved.written;
    total.unchanged += saved.unchanged;
    total.failed += saved.failed;
  };
  if (!deps.archive) return total;
  for (const key of SOURCE_KEYS) {
    const adapter = adapterOf(key);
    for (const season of adapter.seasonal ? await adapter.storedSeasons(deps) : [null]) {
      if (signal.aborted) return total;
      add(await saveSeeds(key, season, deps));
    }
  }
  if (!signal.aborted) add(await saveAliasSeed(deps));
  return total;
}

/** The applied load's files as they are now, so a slow write never puts an older load's back. */
async function appliedFiles(
  key: SourceKey,
  season: number | null,
  deps: DataSourceDeps,
): Promise<readonly SeedFileText[]> {
  const load = await deps.stores.dataLoads.current(key, season);
  if (!load) return [];
  const files = await seedFilesOfLoad(load, deps);
  if (load.origin !== 'seed') return files;
  const held = await Promise.all(files.map(async ({ name }) => (await deps.archive?.getSeed(name)) != null));
  return files.filter((_, i) => held[i]);
}

function save(
  what: string,
  filesOf: () => Promise<readonly SeedFileText[]>,
  deps: DataSourceDeps,
): Promise<SavedSeeds> {
  const { archive, logger } = deps;
  const saved: SavedSeeds = { written: 0, unchanged: 0, failed: 0 };
  if (!archive) return Promise.resolve(saved);
  const failed = (err: unknown, file?: string): void => {
    saved.failed++;
    logger.error('seed file not saved; the nightly run tries again', {
      source: what,
      ...(file ? { file } : {}),
      error: err instanceof Error ? err.message : String(err),
    });
  };
  const run = last.then(async () => {
    try {
      for (const { name, text } of await filesOf()) {
        try {
          if ((await archive.getSeed(name)) === text) saved.unchanged++;
          else {
            await archive.putSeed(name, text);
            saved.written++;
          }
        } catch (err) {
          failed(err, name);
        }
      }
    } catch (err) {
      failed(err);
    }
    return saved;
  });
  last = run;
  return run;
}
