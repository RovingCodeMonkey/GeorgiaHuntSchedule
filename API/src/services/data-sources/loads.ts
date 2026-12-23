/**
 * Loads: every way a source's data comes in, through one path. A load is staged with a preview;
 * staff apply it (or discard it); an applied load can be restored as a new staged load. Start-up
 * records committed seed files as loads too, under the owner's rule (Dec 2026): **a changed seed
 * file applies itself only while the source's data came from a seed file; once staff applied a load,
 * a changed file is staged for them to review instead.**
 */
import {
  SOURCE_KEYS,
  STAGED_LOAD_DAYS,
  type DataLoad,
  type DataSourceSummary,
  type LoadOrigin,
  type SourceKey,
  type StoredDataLoad,
} from '../../domain/data-sources.js';
import { openClashes, type ClashAnswerInput, type ClashChoices } from '../../domain/antlers.js';
import { ConflictError, NotFoundError, ValidationError } from '../../domain/errors.js';
import { sourceBadge } from '../../domain/data-checks.js';
import type { AuditActor } from '../../domain/stores.js';
import { georgiaToday } from '../../lib/georgia-today.js';
import { adapterOf } from './registry.js';
import type { AnySourceAdapter, DataSourceDeps, Fetched, SeedFiles, SeedFileText, UploadedFile } from './types.js';

/** Who start-up's seed loads are recorded as. */
export const SEED_LOAD_ACTOR: AuditActor = { userId: null, label: 'seed', requestId: null };

/** One apply at a time per source, so the conflict check and the write can't interleave. */
const applying = new Map<SourceKey, Promise<unknown>>();

async function serially<T>(key: SourceKey, work: () => Promise<T>): Promise<T> {
  const before = applying.get(key) ?? Promise.resolve();
  const run = before.then(work, work);
  applying.set(
    key,
    run.catch(() => undefined),
  );
  return run;
}

/** Whether this server runs the source's daily check (and offers "Check now"). */
export function checksSource(adapter: AnySourceAdapter, deps: DataSourceDeps): boolean {
  return deps.probes !== null && (adapter.check?.canCheck(deps) ?? false);
}

/** Every source, for the Data sources page. */
export async function listSources(deps: DataSourceDeps, now: Date = new Date()): Promise<DataSourceSummary[]> {
  const { lastApplied, staged } = await deps.stores.dataLoads.overview();
  const checks = new Map((await deps.stores.sourceChecks.list()).map((c) => [c.sourceKey, c]));
  const today = georgiaToday(now);
  const sources: DataSourceSummary[] = [];
  for (const key of SOURCE_KEYS) {
    const adapter = adapterOf(key);
    const checked = checksSource(adapter, deps);
    const check = checks.get(key) ?? null;
    const waiting = staged.get(key) ?? 0;
    const clash = adapter.clashes && waiting > 0 ? await openClashLoad(key, deps) : null;
    sources.push({
      key,
      name: adapter.name,
      description: adapter.description,
      publisher: adapter.publisher,
      ways: [
        ...(adapter.canFetch(deps) && adapter.fetch ? (['fetch'] as const) : []),
        ...(adapter.upload ? (['upload'] as const) : []),
        ...(adapter.form ? (['form'] as const) : []),
        ...(checked ? (['check'] as const) : []),
      ],
      uploadExtensions: adapter.upload?.extensions ?? [],
      seedFiles: adapter.seedFileLabels ?? ['Seed file'],
      seasonal: adapter.seasonal,
      seasonUnit: adapter.seasonUnit ?? 'hunt-year',
      seasons: await adapter.storedSeasons(deps),
      lastApplied: lastApplied.get(key) ?? null,
      staged: waiting,
      clash,
      lastChecked: check?.checkedAt ?? null,
      badge: sourceBadge({
        staged: waiting,
        openClashes: clash?.open ?? 0,
        check,
        expected: (await adapter.expected?.(deps, today)) ?? null,
        checked,
      }),
    });
  }
  return sources;
}

/** The source's newest staged load with clashes still open, and how many. */
async function openClashLoad(key: SourceKey, deps: DataSourceDeps): Promise<DataSourceSummary['clash']> {
  const loads = await deps.stores.dataLoads.list(key, { limit: 200 });
  const load = loads.find((l) => l.status === 'staged' && l.openClashCount > 0);
  return load ? { loadId: load.id, open: load.openClashCount } : null;
}

/** Fetches a season (or the whole source) and stages it. */
export async function stageFetch(
  key: SourceKey,
  season: number | null,
  deps: DataSourceDeps,
  actor: AuditActor,
): Promise<StoredDataLoad> {
  const adapter = adapterOf(key);
  checkSeason(adapter, season);
  if (!adapter.fetch || !adapter.canFetch(deps)) {
    throw new NotFoundError(`Fetching ${adapter.name} is turned off on this server`);
  }
  const fetched = await adapter.fetch(season, deps);
  const archiveKeys: string[] = [];
  if (deps.archive) {
    for (const file of fetched.files) archiveKeys.push(await deps.archive.put(key, file.bytes, file.ext));
  }
  return stage(
    adapter,
    { origin: 'fetch', season, input: fetched.input, sourceUrl: fetched.sourceUrl, archiveKeys, restoredFrom: null },
    deps,
    actor,
  );
}

/**
 * Stages what the daily check downloaded (origin `auto`), unless it is what is applied or a load with
 * the same input is kept (staged, or discarded by staff: they said no). An older automatic load of the
 * same season still waiting is discarded, so one waits at a time. Null: nothing staged.
 */
export async function stageChecked(
  key: SourceKey,
  season: number | null,
  fetched: Fetched<unknown>,
  deps: DataSourceDeps,
  actor: AuditActor,
): Promise<StoredDataLoad | null> {
  const adapter = adapterOf(key);
  checkSeason(adapter, season);
  const hash = adapter.inputHash(fetched.input);
  const current = await deps.stores.dataLoads.current(key, season);
  if (current?.inputSha256 === hash || (await deps.stores.dataLoads.hasInput(key, season, hash))) return null;
  const kept = await deps.stores.dataLoads.list(key, { ...(season === null ? {} : { season }), limit: 200 });
  for (const old of kept) {
    if (old.status === 'staged' && old.origin === 'auto' && old.seasonStartYear === season) {
      await deps.stores.dataLoads.discard(old.id, actor);
    }
  }
  const archiveKeys: string[] = [];
  if (deps.archive) {
    for (const file of fetched.files) archiveKeys.push(await deps.archive.put(key, file.bytes, file.ext));
  }
  return stage(
    adapter,
    { origin: 'auto', season, input: fetched.input, sourceUrl: fetched.sourceUrl, archiveKeys, restoredFrom: null },
    deps,
    actor,
  );
}

/** Stages a file staff uploaded (read by the source's adapter); the file is archived as sent. */
export async function stageUpload(
  key: SourceKey,
  season: number | null,
  file: Omit<UploadedFile, 'ext'>,
  deps: DataSourceDeps,
  actor: AuditActor,
): Promise<StoredDataLoad> {
  const adapter = adapterOf(key);
  if (!adapter.upload) throw new NotFoundError(`${adapter.name} takes no uploads`);
  checkSeason(adapter, season);
  const ext = /\.([a-z0-9]+)$/i.exec(file.name)?.[1]?.toLowerCase() ?? '';
  if (!adapter.upload.extensions.includes(ext)) {
    throw new ValidationError(
      `${adapter.name} takes ${adapter.upload.extensions.map((e) => `.${e}`).join(' or ')} files`,
    );
  }
  const { input, sourceUrl } = await adapter.upload.parse({ ...file, ext }, deps);
  const valid = adapter.parseInput(input);
  const archiveKeys = deps.archive ? [await deps.archive.put(key, file.bytes, ext)] : [];
  return stage(
    adapter,
    { origin: 'upload', season, input: valid, sourceUrl, archiveKeys, restoredFrom: null },
    deps,
    actor,
  );
}

/** Stages rows staff typed in the source's form (checked against the source's own schema). */
export async function stageForm(
  key: SourceKey,
  season: number | null,
  input: unknown,
  deps: DataSourceDeps,
  actor: AuditActor,
): Promise<StoredDataLoad> {
  const adapter = adapterOf(key);
  checkSeason(adapter, season);
  if (!adapter.form) throw new NotFoundError(`${adapter.name} has no form`);
  const valid = adapter.parseInput(input);
  return stage(
    adapter,
    {
      origin: 'form',
      season,
      input: valid,
      sourceUrl: adapter.form.formSourceUrl(valid),
      archiveKeys: [],
      restoredFrom: null,
    },
    deps,
    actor,
  );
}

/**
 * The applied load's input, which a source's form starts from (null: nothing applied yet), or the
 * input of one of the source's loads (`loadId`: a staged PDF read staff finish in the form).
 */
export async function currentInput(
  key: SourceKey,
  season: number | null,
  deps: DataSourceDeps,
  loadId: number | null = null,
): Promise<unknown> {
  const adapter = adapterOf(key);
  if (!adapter.form) throw new NotFoundError(`${adapter.name} has no form`);
  if (loadId !== null) {
    const load = await deps.stores.dataLoads.get(loadId);
    if (load?.sourceKey !== key) throw new NotFoundError('No such load');
    return adapter.parseInput(load.input);
  }
  checkSeason(adapter, season);
  const current = await deps.stores.dataLoads.current(key, season);
  return current ? adapter.parseInput(current.input) : null;
}

/**
 * Applies a staged load: refuses one with errors, or one previewed against a load that is no
 * longer the applied one (409: preview it again). Takes a database backup first.
 */
export async function applyLoad(id: number, deps: DataSourceDeps, actor: AuditActor): Promise<StoredDataLoad> {
  const load = await loadById(id, deps);
  return serially(load.sourceKey, async () => {
    const fresh = await loadById(id, deps);
    if (fresh.status !== 'staged') throw new ConflictError(`This load was already ${fresh.status}`);
    if (fresh.preview.errors.length > 0) {
      throw new ValidationError('This load has errors; it can only be discarded');
    }
    const current = await deps.stores.dataLoads.current(fresh.sourceKey, fresh.seasonStartYear);
    if ((current?.id ?? null) !== fresh.baseLoadId) {
      throw new ConflictError('Another load was applied since this preview; preview it again');
    }
    const adapter = adapterOf(fresh.sourceKey);
    if (adapter.clashes) {
      // Staff's scores may have moved since the preview: the answers must hold for them as they are now.
      const live = await adapter.clashes(fresh.input, deps);
      const open = openClashes(live, fresh.choices);
      if (open.length > 0) {
        await deps.stores.dataLoads.updatePreview(id, { ...fresh.preview, clashes: live }, fresh.baseLoadId);
        throw new ConflictError(
          `${String(open.length)} ${open.length === 1 ? 'clash needs' : 'clashes need'} an answer before this load can be applied`,
        );
      }
    }
    await deps.stores.backup(backupReason(fresh));
    await adapter.apply(fresh.input, fresh.seasonStartYear, deps, actor, fresh.choices);
    return deps.stores.dataLoads.markApplied(id, actor);
  });
}

export async function discardLoad(id: number, deps: DataSourceDeps, actor: AuditActor): Promise<StoredDataLoad> {
  await loadById(id, deps);
  return deps.stores.dataLoads.discard(id, actor);
}

/** Stages an applied (or superseded) load's input again, previewed against what is stored now. */
export async function restoreLoad(id: number, deps: DataSourceDeps, actor: AuditActor): Promise<StoredDataLoad> {
  const load = await loadById(id, deps);
  if (load.status !== 'applied' && load.status !== 'superseded') {
    throw new ConflictError('Only an applied load can be restored');
  }
  return stage(
    adapterOf(load.sourceKey),
    {
      origin: 'restore',
      season: load.seasonStartYear,
      input: load.input,
      sourceUrl: load.sourceUrl,
      archiveKeys: load.archiveKeys,
      restoredFrom: load.id,
    },
    deps,
    actor,
  );
}

/**
 * Saves staff's answers to a staged load's clashes: each must name a clash of its preview and the
 * staff score it answers (a later change to that score asks again). An answer to a score the preview
 * no longer holds is a 409: whoever sent it was looking at an older one.
 */
export async function saveChoices(
  id: number,
  answers: Readonly<Record<string, ClashAnswerInput>>,
  deps: DataSourceDeps,
  actor: AuditActor,
): Promise<StoredDataLoad> {
  const load = await loadById(id, deps);
  if (load.status !== 'staged') throw new ConflictError(`This load was already ${load.status}`);
  const clashes = new Map((load.preview.clashes ?? []).map((c) => [String(c.landId), c]));
  const choices: ClashChoices = {};
  for (const [landId, answer] of Object.entries(answers)) {
    const clash = clashes.get(landId);
    if (!clash) throw new ValidationError(`Land ${landId} has no clash in this load`);
    if (answer.staff_updated_at !== clash.staff.updatedAt) {
      throw new ConflictError(`Staff’s score for ${clash.landName} changed; look at it again`);
    }
    choices[landId] = { ...answer, answered_by: actor.label };
  }
  return deps.stores.dataLoads.saveChoices(id, choices);
}

/**
 * Previews a source's staged loads again after staff changed one of their own values it can clash
 * with, so its badge and load page ask about what holds now. Each keeps the load it was compared
 * with, so one staged before another was applied is still refused.
 */
export async function refreshStagedClashes(key: SourceKey, deps: DataSourceDeps): Promise<void> {
  const adapter = adapterOf(key);
  await serially(key, async () => {
    for (const { id, status } of await deps.stores.dataLoads.list(key, { limit: 200 })) {
      if (status !== 'staged') continue;
      const load = await loadById(id, deps);
      const preview = await adapter.preview(load.input, load.seasonStartYear, deps);
      try {
        await deps.stores.dataLoads.updatePreview(id, preview, load.baseLoadId);
      } catch (err) {
        // Discarded meanwhile: nothing left to ask. Staff's own change is already saved.
        if (!(err instanceof ConflictError)) throw err;
      }
    }
  });
}

/** Previews a staged load again (after a new alias, or another load was applied). */
export async function refreshPreview(id: number, deps: DataSourceDeps): Promise<StoredDataLoad> {
  const load = await loadById(id, deps);
  if (load.status !== 'staged') throw new ConflictError(`This load was already ${load.status}`);
  const adapter = adapterOf(load.sourceKey);
  const preview = await adapter.preview(load.input, load.seasonStartYear, deps);
  const current = await deps.stores.dataLoads.current(load.sourceKey, load.seasonStartYear);
  return deps.stores.dataLoads.updatePreview(id, preview, current?.id ?? null);
}

/**
 * A load's seed file (what `API/seed/` would hold for it): the `part`th, for a source with several
 * (`seedFileLabels`). NotFoundError past the last.
 */
export async function seedFileOf(id: number, deps: DataSourceDeps, part = 0): Promise<{ name: string; text: string }> {
  const file = (await seedFilesOf(id, deps))[part];
  if (!file) throw new NotFoundError('No such seed file');
  return file;
}

/** Every seed file of a load, in its source's `seedFileLabels` order. */
export async function seedFilesOf(id: number, deps: DataSourceDeps): Promise<readonly SeedFileText[]> {
  const load = await loadById(id, deps);
  const files = await adapterOf(load.sourceKey).seedFile(
    load.input,
    load.seasonStartYear,
    { sourceUrl: load.sourceUrl, createdAt: load.createdAt },
    deps,
  );
  return isSeedFileList(files) ? files : [files];
}

function isSeedFileList(files: SeedFiles): files is readonly SeedFileText[] {
  return Array.isArray(files);
}

export interface SeedSyncResult {
  readonly applied: readonly string[];
  readonly staged: readonly string[];
  readonly adopted: readonly string[];
}

/**
 * Start-up: each committed seed file against the source's applied load for its season.
 * - Same input: nothing.
 * - No load recorded yet and nothing stored: applied (a fresh database).
 * - No load recorded yet but data stored (a database from before loads were recorded): recorded as
 *   the applied seed load without writing, so its history starts somewhere.
 * - The applied load came from a seed file: the changed file is applied.
 * - Staff applied a load: the changed file is staged for review (once per file content).
 * - The file clashes with staff's own values (trophy antlers): staged for review, as above.
 */
export async function syncSeedLoads(
  deps: DataSourceDeps,
  keys: readonly SourceKey[] = SOURCE_KEYS,
): Promise<SeedSyncResult> {
  const applied: string[] = [];
  const staged: string[] = [];
  const adopted: string[] = [];
  for (const key of keys) {
    const adapter = adapterOf(key);
    let appliedAny = false;
    for (const seed of await adapter.seeds(deps)) {
      const label = seed.season === null ? key : `${key} ${String(seed.season)}`;
      const hash = adapter.inputHash(seed.input);
      const current = await deps.stores.dataLoads.current(key, seed.season);
      if (current?.inputSha256 === hash) continue;
      const preview = await adapter.preview(seed.input, seed.season, deps);
      const record = {
        sourceKey: key,
        seasonStartYear: seed.season,
        origin: 'seed' as const,
        baseLoadId: current?.id ?? null,
        sourceUrl: seed.sourceUrl,
        fileName: null,
        fileSha256: null,
        inputSha256: hash,
        archiveKeys: [],
        input: seed.input,
        preview,
        restoredFrom: null,
      };
      if (!current && (await adapter.hasData(seed.season, deps))) {
        await deps.stores.dataLoads.create({ ...record, status: 'applied' }, SEED_LOAD_ACTOR);
        adopted.push(label);
      } else if ((!current || current.origin === 'seed') && (preview.clashes?.length ?? 0) > 0) {
        // A changed seed file that clashes with staff's scores waits for them like any other load.
        if (!(await deps.stores.dataLoads.hasInput(key, seed.season, hash))) {
          await deps.stores.dataLoads.create({ ...record, status: 'staged' }, SEED_LOAD_ACTOR);
          staged.push(label);
        }
      } else if (!current || current.origin === 'seed') {
        if (preview.errors.length > 0) {
          deps.logger.warn('seed file has errors; not loaded', {
            source: key,
            season: seed.season,
            errors: preview.errors,
          });
          continue;
        }
        await adapter.apply(seed.input, seed.season, deps, SEED_LOAD_ACTOR, {});
        await deps.stores.dataLoads.create({ ...record, status: 'applied' }, SEED_LOAD_ACTOR);
        applied.push(label);
        appliedAny = true;
      } else if (!(await deps.stores.dataLoads.hasInput(key, seed.season, hash))) {
        await deps.stores.dataLoads.create({ ...record, status: 'staged' }, SEED_LOAD_ACTOR);
        staged.push(label);
      }
    }
    await adapter.afterSeeds?.(appliedAny, deps);
  }
  if (applied.length + staged.length + adopted.length > 0) {
    deps.logger.info('seed loads', { applied, staged, adopted });
  }
  return { applied, staged, adopted };
}

/** Deletes staged and discarded loads older than `STAGED_LOAD_DAYS`. */
export async function pruneLoads(deps: DataSourceDeps, now: Date = new Date()): Promise<number> {
  const before = new Date(now.getTime() - STAGED_LOAD_DAYS * 86_400_000).toISOString();
  return deps.stores.dataLoads.prune(before);
}

/** The load the API shows (its input stays on the server). */
export function toDataLoad(load: StoredDataLoad): DataLoad {
  const { input: _input, ...shown } = load;
  return shown;
}

interface StageInput {
  readonly origin: LoadOrigin;
  readonly season: number | null;
  readonly input: unknown;
  readonly sourceUrl: string | null;
  readonly archiveKeys: readonly string[];
  readonly restoredFrom: number | null;
}

async function stage(
  adapter: AnySourceAdapter,
  what: StageInput,
  deps: DataSourceDeps,
  actor: AuditActor,
): Promise<StoredDataLoad> {
  const preview = await adapter.preview(what.input, what.season, deps);
  const current = await deps.stores.dataLoads.current(adapter.key, what.season);
  return deps.stores.dataLoads.create(
    {
      sourceKey: adapter.key,
      seasonStartYear: what.season,
      origin: what.origin,
      status: 'staged',
      baseLoadId: current?.id ?? null,
      sourceUrl: what.sourceUrl,
      fileName: null,
      fileSha256: null,
      inputSha256: adapter.inputHash(what.input),
      archiveKeys: what.archiveKeys,
      input: what.input,
      preview,
      restoredFrom: what.restoredFrom,
    },
    actor,
  );
}

async function loadById(id: number, deps: DataSourceDeps): Promise<StoredDataLoad> {
  const load = await deps.stores.dataLoads.get(id);
  if (!load) throw new NotFoundError('No such load');
  return load;
}

function checkSeason(adapter: AnySourceAdapter, season: number | null): void {
  if (adapter.seasonal && season === null) throw new ValidationError(`${adapter.name} needs a season`);
  if (!adapter.seasonal && season !== null) throw new ValidationError(`${adapter.name} has no seasons`);
}

function backupReason(load: StoredDataLoad): string {
  return `before-${load.sourceKey}${load.seasonStartYear === null ? '' : `-${String(load.seasonStartYear)}`}`;
}
