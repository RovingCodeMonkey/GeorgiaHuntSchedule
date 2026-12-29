/**
 * What every data source adapter provides. One adapter per source (`registry.ts`); the load service
 * (`loads.ts`) runs stage → preview → apply, restore and the start-up seed rule for all of them.
 */
import { createHash } from 'node:crypto';
import type { z } from 'zod';
import type { BookletProfile } from '../../config/profile.js';
import type { CountyOutlines } from '../../domain/county-graph.js';
import type { ProbeState, SourceProbes } from '../../domain/data-checks.js';
import type { LoadPreview, SeasonUnit, SourceArchive, SourceKey } from '../../domain/data-sources.js';
import { ValidationError } from '../../domain/errors.js';
import type { HarvestSource } from '../../domain/harvest.js';
import type { LandOutlineSource } from '../../domain/land-outlines.js';
import type { AntlerClash, ClashChoices } from '../../domain/antlers.js';
import type {
  AntlersSeedFiles,
  BearHarvestSeedFiles,
  CorpsAreasSeedFiles,
  CorpsLandsSeedFiles,
  CountyNoticeSeedFiles,
  DeerRegistrySeedFiles,
  HarvestSeedFiles,
  LandAreasSeedFiles,
  LandShapesSeedFiles,
  MastSeedFiles,
  RutSeedFiles,
  TurkeySeedFiles,
  WmaInfoSeedFiles,
} from '../../domain/seed.js';
import type { TurkeySource } from '../../domain/county-harvest.js';
import type { AuditActor, Stores } from '../../domain/stores.js';
import type { PageText } from '../../domain/text.js';
import type { WmaInfoSource } from '../../domain/wma-info.js';
import type { Logger } from '../../lib/logger.js';
import type { BuildOutlines } from '../land-outlines.js';

/** Everything adapters need, injected (the HTTP deps, a CLI, or start-up). */
export interface DataSourceDeps {
  readonly stores: Stores;
  readonly profile: BookletProfile;
  readonly logger: Logger;
  /** Null when the source's fetches are off (HARVEST_STATS_URL=off): it then offers no fetch. */
  readonly harvestSource: HarvestSource | null;
  readonly harvestSourceUrl: string | null;
  readonly harvestSeeds: HarvestSeedFiles | null;
  /** DNR's Game Check turkey layers; null when fetches are off (HARVEST_STATS_URL=off). */
  readonly turkeySource: TurkeySource | null;
  readonly turkeySeeds: TurkeySeedFiles | null;
  /** DNR's property layer (amenities); null when fetches are off. */
  readonly wmaInfoSource: WmaInfoSource | null;
  readonly wmaInfoSeeds: WmaInfoSeedFiles | null;
  /** DNR's hunting map, its 2018 layer and PAD-US (land outlines); null when fetches are off. */
  readonly landOutlineSource: LandOutlineSource | null;
  /** Matches them to our lands in a thread (the server); absent or null: here (commands, start-up, unit tests). */
  readonly buildOutlines?: BuildOutlines | null;
  /** The text of a PDF staff uploaded, read in a thread (the server); absent or null: here (commands, unit tests). */
  readonly readPdf?: ((bytes: Uint8Array) => Promise<readonly PageText[]>) | null;
  /** The committed land outlines and designated areas; null: no seed files (unit tests). */
  readonly landShapeSeeds: LandShapesSeedFiles | null;
  readonly landAreaSeeds: LandAreasSeedFiles | null;
  /** The committed rut map; null: no seed files (unit tests). */
  readonly rutSeeds: RutSeedFiles | null;
  /** The committed acorn surveys and route table; null: no seed files (unit tests). */
  readonly mastSeeds: MastSeedFiles | null;
  readonly bearSeeds: BearHarvestSeedFiles | null;
  /** The committed county notices (CWD); null: no seed files (unit tests). */
  readonly noticeSeeds: CountyNoticeSeedFiles | null;
  /** The committed Corps of Engineers projects; absent or null: no seed files (unit tests). */
  readonly corpsSeeds?: CorpsLandsSeedFiles | null;
  /** The Corps projects' hunting areas, read off their maps (the outline build); absent or null: none. */
  readonly corpsAreaSeeds?: CorpsAreasSeedFiles | null;
  /** The committed trophy list; absent or null: no seed files (unit tests). */
  readonly antlerSeeds?: AntlersSeedFiles | null;
  /** The committed Deer Registry rows; absent or null: no seed files (unit tests). */
  readonly deerRegistrySeeds?: DeerRegistrySeedFiles | null;
  /** Georgia's counties (the committed outlines); empty when unknown (unit tests): then the lookup list. */
  countyNames(): Promise<readonly string[]>;
  /** Georgia's county outlines (which counties border which); null when unknown (unit tests). */
  countyOutlines(): Promise<CountyOutlines | null>;
  /** Null: raw files aren't kept (unit tests). */
  readonly archive: SourceArchive | null;
  /** The daily check's requests; null: this server doesn't check sources (DATA_CHECKS off). */
  readonly probes: SourceProbes | null;
}

/** What a source's check is given. */
export interface CheckContext {
  readonly deps: DataSourceDeps;
  /** Metered: each request counts against the run's budget. */
  readonly probes: SourceProbes;
  /** What the probes remembered last time (empty the first time). */
  readonly previous: Readonly<Record<string, ProbeState>>;
  readonly now: Date;
  /** Counts a request made outside the probes (a download) against the budget; throws when it is used up. */
  spend(): void;
}

/** What a source's check found. */
export interface CheckResult<I> {
  /** What to remember for next time. */
  readonly probes: Readonly<Record<string, ProbeState>>;
  /** A probe found the source changed (even when nothing needed staging). */
  readonly changed: boolean;
  /** Downloads that differ from what is applied, to stage (origin `auto`) unless already staged. */
  readonly found: readonly { readonly season: number | null; readonly fetched: Fetched<I> }[];
  /** For staff, when the source changed in a way the check couldn't stage. */
  readonly note: string | null;
  /** What happened, for a person. */
  readonly message: string;
}

/** The daily check of a source (admin data-sources plan, section 6). */
export interface SourceCheckSpec<I> {
  /** Whether this server can check it (its source switched on). */
  canCheck(deps: DataSourceDeps): boolean;
  /** Days between checks on that Georgia date (busier months are checked daily). */
  everyDays(today: string): number;
  run(ctx: CheckContext): Promise<CheckResult<I>>;
}

/** A fetched input and the raw files it came from (archived before staging). */
export interface Fetched<I> {
  readonly input: I;
  readonly sourceUrl: string | null;
  readonly files: readonly { readonly bytes: Uint8Array; readonly ext: string }[];
}

/** A file staff uploaded, with the upload's text fields. */
export interface UploadedFile {
  readonly name: string;
  readonly ext: string;
  readonly bytes: Uint8Array;
  readonly fields: {
    readonly sourceKey?: string | undefined;
    readonly sourceName?: string | undefined;
    readonly sourceUrl?: string | undefined;
  };
}

/** One committed seed file's input. */
export interface SeedEntry<I> {
  readonly season: number | null;
  readonly input: I;
  readonly sourceUrl: string | null;
}

export interface DataSourceAdapter<I> {
  readonly key: SourceKey;
  /** "WMA hunt summaries". */
  readonly name: string;
  /** One sentence for the Data sources page. */
  readonly description: string;
  /** "Georgia DNR". */
  readonly publisher: string;
  /** Loaded per hunt year (`season` required) or as one whole (`season` null). */
  readonly seasonal: boolean;
  /** How staff name a season: a hunt year ("2025–26"), or the spring it ends in (turkey: spring 2026 = 2025). */
  readonly seasonUnit?: SeasonUnit;
  readonly inputSchema: z.ZodType<I>;
  /** A hash of what the source said (not when it was fetched): an unchanged source stages nothing. */
  inputHash(input: I): string;
  /** Whether this server can fetch it now (the source switched on). */
  canFetch(deps: DataSourceDeps): boolean;
  fetch?(season: number | null, deps: DataSourceDeps): Promise<Fetched<I>>;
  /**
   * Staff type it in the admin area (`POST /sources/:key/form`), starting from the applied load's
   * input. `formSourceUrl` names where the typed list came from.
   */
  readonly form?: { formSourceUrl(input: I): string | null };
  /**
   * Staff upload a file as a load (`POST /sources/:key/upload`): `extensions` it takes (lower case,
   * no dot), and `parse`, which reads the file and the upload's text fields into an input (a
   * `ValidationError` for a file it can't read). The file is archived as sent.
   */
  readonly upload?: {
    readonly extensions: readonly string[];
    parse(file: UploadedFile, deps: DataSourceDeps): Promise<{ input: I; sourceUrl: string | null }>;
  };
  /** The daily check for new data at the source. */
  readonly check?: SourceCheckSpec<I>;
  /** "The 2025–26 summaries usually appear by June" once that is overdue (Georgia date), else null. */
  expected?(deps: DataSourceDeps, today: string): Promise<string | null>;
  /** Matches names, runs checks and diffs against what is stored. Writes nothing. */
  preview(input: I, season: number | null, deps: DataSourceDeps): Promise<LoadPreview>;
  /**
   * Replaces the source's stored rows for that season (and recomputes what depends on them).
   * `choices`: staff's answers to the load's clashes (trophy antlers; empty otherwise).
   */
  apply(input: I, season: number | null, deps: DataSourceDeps, actor: AuditActor, choices: ClashChoices): Promise<void>;
  /**
   * The clashes the input has with staff's own values now (trophy antlers): `applyLoad` works them
   * out again before it writes and refuses while one has no answer that holds.
   */
  readonly clashes?: (input: I, deps: DataSourceDeps) => Promise<AntlerClash[]>;
  /** Seasons the database holds (empty for a source without seasons). */
  storedSeasons(deps: DataSourceDeps): Promise<number[]>;
  /** Whether the database holds anything for that season (loaded before loads were recorded, too). */
  hasData(season: number | null, deps: DataSourceDeps): Promise<boolean>;
  /** The committed seed files, oldest season first. */
  seeds(deps: DataSourceDeps): Promise<SeedEntry<I>[]>;
  /** Runs once after start-up's seed pass, told whether anything was applied. */
  afterSeeds?(applied: boolean, deps: DataSourceDeps): Promise<void>;
  /**
   * What each seed file is, for a source with several ("Outlines", "Marked areas"); one file
   * otherwise. `seedFile` returns them in this order.
   */
  readonly seedFileLabels?: readonly string[];
  /**
   * The seed file(s) for an input, to commit (`API/seed/`): a file shared by several loads reads the
   * rest. Several files in `seedFileLabels` order.
   */
  seedFile(
    input: I,
    season: number | null,
    meta: { readonly sourceUrl: string | null; readonly createdAt: string },
    deps: DataSourceDeps,
  ): SeedFiles | Promise<SeedFiles>;
}

/** One seed file, or several in `seedFileLabels` order. */
export type SeedFiles = SeedFileText | readonly SeedFileText[];

/** An adapter whose input is checked against its schema at every call (inputs come back from the database). */
export type AnySourceAdapter = Omit<
  DataSourceAdapter<unknown>,
  'inputSchema' | 'inputHash' | 'preview' | 'apply' | 'seedFile' | 'form' | 'clashes'
> & {
  readonly form?: { formSourceUrl(input: unknown): string | null };
  /** Checks an input against the source's schema (a typed form), throwing a ValidationError. */
  parseInput(input: unknown): unknown;
  inputHash(input: unknown): string;
  preview(input: unknown, season: number | null, deps: DataSourceDeps): Promise<LoadPreview>;
  apply(
    input: unknown,
    season: number | null,
    deps: DataSourceDeps,
    actor: AuditActor,
    choices?: ClashChoices,
  ): Promise<void>;
  readonly clashes?: (input: unknown, deps: DataSourceDeps) => Promise<AntlerClash[]>;
  seedFile(
    input: unknown,
    season: number | null,
    meta: { readonly sourceUrl: string | null; readonly createdAt: string },
    deps: DataSourceDeps,
  ): SeedFiles | Promise<SeedFiles>;
};

export interface SeedFileText {
  readonly name: string;
  readonly text: string;
}

/** Wraps a typed adapter so the load service can hold every adapter in one registry. */
export function defineSource<I>(adapter: DataSourceAdapter<I>): AnySourceAdapter {
  const parse = (input: unknown): I => {
    const parsed = adapter.inputSchema.safeParse(input);
    if (!parsed.success) {
      const first = parsed.error.issues[0]?.message;
      throw new ValidationError(`The ${adapter.name} input doesn't match its format${first ? `: ${first}` : ''}`);
    }
    return parsed.data;
  };
  const { form, clashes, ...rest } = adapter;
  return {
    ...rest,
    ...(form ? { form: { formSourceUrl: (input: unknown) => form.formSourceUrl(parse(input)) } } : {}),
    ...(clashes ? { clashes: (input: unknown, deps: DataSourceDeps) => clashes(parse(input), deps) } : {}),
    parseInput: parse,
    inputHash: (input) => adapter.inputHash(parse(input)),
    preview: (input, season, deps) => adapter.preview(parse(input), season, deps),
    apply: (input, season, deps, actor, choices = {}) => adapter.apply(parse(input), season, deps, actor, choices),
    seedFile: (input, season, meta, deps) => adapter.seedFile(parse(input), season, meta, deps),
  };
}

export function sha256(text: string | Uint8Array): string {
  return createHash('sha256').update(text).digest('hex');
}

/** Counts and changed rows between two keyed row sets (cells compared by value). */
export function diffRows(
  before: ReadonlyMap<string, { readonly label: string; readonly cells: Readonly<Record<string, LoadPreviewCell>> }>,
  after: ReadonlyMap<string, { readonly label: string; readonly cells: Readonly<Record<string, LoadPreviewCell>> }>,
  maxChanges: number,
): Pick<LoadPreview, 'counts' | 'changes'> {
  const added: LoadPreview['changes'][number][] = [];
  const changed: LoadPreview['changes'][number][] = [];
  const removed: LoadPreview['changes'][number][] = [];
  let unchanged = 0;
  for (const [key, row] of after) {
    const old = before.get(key);
    if (!old) added.push({ kind: 'added', key, label: row.label, before: null, after: row.cells });
    else if (sameCells(old.cells, row.cells)) unchanged++;
    else changed.push({ kind: 'changed', key, label: row.label, before: old.cells, after: row.cells });
  }
  for (const [key, row] of before) {
    if (!after.has(key)) removed.push({ kind: 'removed', key, label: row.label, before: row.cells, after: null });
  }
  const byLabel = (a: { label: string }, b: { label: string }): number => a.label.localeCompare(b.label);
  return {
    counts: { added: added.length, changed: changed.length, removed: removed.length, unchanged },
    changes: [...added.sort(byLabel), ...changed.sort(byLabel), ...removed.sort(byLabel)].slice(0, maxChanges),
  };
}

type LoadPreviewCell = string | number | boolean | null;

function sameCells(
  a: Readonly<Record<string, LoadPreviewCell>>,
  b: Readonly<Record<string, LoadPreviewCell>>,
): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) if ((a[k] ?? null) !== (b[k] ?? null)) return false;
  return true;
}
