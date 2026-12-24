/**
 * Data sources: the published figures the app loads (DNR's harvest summaries today; turkey, bear, CWD,
 * acorns, amenities and outlines as their adapters are built). Every way in stages a **load** first:
 * staff read its preview (what would change, names that matched loosely or not at all, checks that
 * failed) and apply it. Applied loads keep their input, so any of them can be restored as a new load.
 * No I/O here. See docs/history/2026-12-admin-data-sources.md.
 */
import { z } from 'zod';
import type { AntlerClash, AntlersSeed, ClashChoices } from './antlers.js';
import { BOOKLET_PAGE_KEY_PATTERN } from './booklet-pages.js';
import type { CorpsLandsSeed } from './corps.js';
import type { BearLoad } from './county-harvest.js';
import type { SourceBadge } from './data-checks.js';
import type { CountyNoticeSet } from './notices.js';
import type { MastRoutesInput, MastSurvey } from './mast.js';
import type { RutSeed } from './rut.js';

/** Every source with an adapter. A new source adds its key here and its adapter to `DATA_SOURCES`. */
export const SOURCE_KEYS = [
  'wma-summaries',
  'turkey',
  'bear',
  'wma-info',
  'land-outlines',
  'corps-lands',
  'rut',
  'mast-routes',
  'mast',
  'cwd',
  'deer-registry',
  'antlers',
] as const;
export type SourceKey = (typeof SOURCE_KEYS)[number];

export function isSourceKey(value: string): value is SourceKey {
  return (SOURCE_KEYS as readonly string[]).includes(value);
}

/** How a load came in. `seed`: a committed seed file at start-up; `auto`: the daily check. */
export const LOAD_ORIGINS = ['fetch', 'upload', 'form', 'seed', 'restore', 'auto'] as const;
export type LoadOrigin = (typeof LOAD_ORIGINS)[number];

/** `superseded`: was applied, then another load of the same source and season was. */
export const LOAD_STATUSES = ['staged', 'applied', 'discarded', 'superseded'] as const;
export type LoadStatus = (typeof LOAD_STATUSES)[number];

/** Staged and discarded loads older than this are deleted at start-up; applied ones are kept. */
export const STAGED_LOAD_DAYS = 30;

/** At most this many changed rows are kept in a preview (counts stay exact). */
export const MAX_PREVIEW_CHANGES = 2000;

export type CellValue = string | number | boolean | null;

/** One row a load would add, change or remove, keyed as the source keys it. */
export interface RowChange {
  readonly kind: 'added' | 'changed' | 'removed';
  readonly key: string;
  /** What a person reads ("Cohutta WMA: Deer Archery Either Sex"). */
  readonly label: string;
  readonly before: Readonly<Record<string, CellValue>> | null;
  readonly after: Readonly<Record<string, CellValue>> | null;
}

export interface LooseMatch {
  readonly sourceName: string;
  readonly matchedName: string;
  /** "loose", "tokens", "prefix", "parent", "alias" (a staff or profile alias). */
  readonly method: string;
}

/** The same shape for every source; the Web renders it with one component. */
export interface LoadPreview {
  readonly counts: {
    readonly added: number;
    readonly changed: number;
    readonly removed: number;
    readonly unchanged: number;
  };
  /** Changed rows, at most `MAX_PREVIEW_CHANGES`, added first. */
  readonly changes: readonly RowChange[];
  /** Source-specific figures ("Rows fetched": 812, "Hunts that gain history": 14). */
  readonly facts: readonly { readonly label: string; readonly value: number | string }[];
  /** Source names matched to none of our places (their rows are not stored). */
  readonly notMatched: readonly string[];
  readonly looseMatches: readonly LooseMatch[];
  /** Block apply. */
  readonly errors: readonly string[];
  /** Don't block apply. */
  readonly warnings: readonly string[];
  /**
   * Staff's scores the load would change against their will (trophy antlers): apply waits until each
   * has an answer. Absent for other sources.
   */
  readonly clashes?: readonly AntlerClash[];
}

/** A load without its input, as lists show it. */
export interface DataLoadSummary {
  readonly id: number;
  readonly sourceKey: SourceKey;
  readonly seasonStartYear: number | null;
  readonly origin: LoadOrigin;
  readonly status: LoadStatus;
  readonly baseLoadId: number | null;
  readonly sourceUrl: string | null;
  readonly fileName: string | null;
  readonly fileSha256: string | null;
  readonly inputSha256: string;
  readonly archiveKeys: readonly string[];
  readonly counts: LoadPreview['counts'];
  readonly errorCount: number;
  readonly warningCount: number;
  /** Clashes still waiting for an answer (0 for other sources). */
  readonly openClashCount: number;
  readonly createdAt: string;
  readonly createdBy: string | null;
  readonly createdByLabel: string | null;
  readonly appliedAt: string | null;
  readonly appliedByLabel: string | null;
  readonly restoredFrom: number | null;
}

/** One load with its preview (the input stays on the server). */
export interface DataLoad extends DataLoadSummary {
  readonly preview: LoadPreview;
  /** Staff's answers to its clashes, by land id. */
  readonly choices: ClashChoices;
}

/** A stored load with its input, for the services. */
export interface StoredDataLoad extends DataLoad {
  readonly input: unknown;
}

export interface NewDataLoad {
  readonly sourceKey: SourceKey;
  readonly seasonStartYear: number | null;
  readonly origin: LoadOrigin;
  readonly status: 'staged' | 'applied';
  readonly baseLoadId: number | null;
  readonly sourceUrl: string | null;
  readonly fileName: string | null;
  readonly fileSha256: string | null;
  readonly inputSha256: string;
  readonly archiveKeys: readonly string[];
  readonly input: unknown;
  readonly preview: LoadPreview;
  readonly restoredFrom: number | null;
}

/** How staff name a seasonal source's seasons: hunt years, or springs (a spring belongs to the hunt year before it). */
export type SeasonUnit = 'hunt-year' | 'spring';

/** One source as the Data sources page lists it. */
export interface DataSourceSummary {
  readonly key: SourceKey;
  readonly name: string;
  readonly description: string;
  readonly publisher: string;
  /** Ways in this server offers (a fetch needs its source switched on; `check`: the daily check, on demand too). */
  readonly ways: readonly ('fetch' | 'upload' | 'form' | 'check')[];
  /** File extensions an upload takes, lower case without the dot (empty without `upload`). */
  readonly uploadExtensions: readonly string[];
  /** What each of a load's seed files is (`GET /loads/:id/seed?part=n`); one "Seed file" for most sources. */
  readonly seedFiles: readonly string[];
  readonly seasonal: boolean;
  readonly seasonUnit: SeasonUnit;
  /** Seasons the database holds, ascending (empty for a source without seasons). */
  readonly seasons: readonly number[];
  readonly lastApplied: DataLoadSummary | null;
  /** Staged loads waiting for staff. */
  readonly staged: number;
  /** The newest staged load with clashes staff haven't answered (trophy antlers), or null. */
  readonly clash: { readonly loadId: number; readonly open: number } | null;
  /** When the daily check last looked (ISO), or null. */
  readonly lastChecked: string | null;
  readonly badge: SourceBadge;
}

/**
 * Raw files behind loads (fetched responses, uploads), kept so a load can be checked against what the
 * source published and re-read after a parser fix. Keyed `raw/<source>/<sha256>.<ext>`, so one file
 * is stored once. A folder for developers and tests; S3 in production (`SOURCE_ARCHIVE_BUCKET`).
 *
 * It also holds the seed files of what staff applied (`seeds/<file>`, replaced at each change), which
 * `.github/workflows/seed-sync.yml` copies into `API/seed/`.
 */
export interface SourceArchive {
  /** Stores the bytes (unless already there) and returns their key. */
  put(sourceKey: SourceKey, bytes: Uint8Array, ext: string): Promise<string>;
  /**
   * Stores the bytes under a key the caller names (unless a file is already there): a booklet PDF
   * (`bookletPdfKey`) or a page picture drawn from it (`bookletPageKey`). Throws for any other key.
   */
  putAt(key: string, bytes: Uint8Array): Promise<void>;
  /** The bytes, or null when the key isn't there. */
  get(key: string): Promise<Uint8Array<ArrayBuffer> | null>;
  /** Stores a seed file under its name in `API/seed/`, replacing the one there. Throws for any other kind of name. */
  putSeed(name: string, text: string): Promise<void>;
  /** The seed file's text, or null when none was stored. */
  getSeed(name: string): Promise<string | null>;
}

/** The archive key of a seed file. Throws for a name that isn't one. */
export function seedKey(name: string): string {
  if (!/^[a-z0-9][a-z0-9-]*\.(json|geojson)$/.test(name)) throw new Error(`Not a seed file name: ${name}`);
  return `seeds/${name}`;
}

/** The archive key of a file: content-addressed, so the same file is stored once. */
export function archiveKey(sourceKey: SourceKey, sha256: string, ext: string): string {
  return `raw/${sourceKey}/${sha256}.${ext}`;
}

/** Raw source file keys this archive ever hands out (anything else is refused before touching storage). */
export const ARCHIVE_KEY_PATTERN = /^raw\/[a-z0-9-]+\/[0-9a-f]{64}\.[a-z0-9.]{1,12}$/;

/** Any key the archive stores: a raw source file, or a booklet page picture. */
export function isArchiveKey(key: string): boolean {
  return ARCHIVE_KEY_PATTERN.test(key) || BOOKLET_PAGE_KEY_PATTERN.test(key);
}

/** A staff-kept spelling: how a source names a place, and which of ours it is. */
export interface PlaceAlias {
  readonly id: number;
  readonly sourceName: string;
  readonly publicLandId: number | null;
  readonly publicLandName: string | null;
  readonly locationName: string | null;
  /** Not one of our places: stop reporting it. */
  readonly ignore: boolean;
  readonly version: number;
}

const SourceNameSchema = z.string().trim().min(1).max(200);

/** Exactly one of a public land, a hunt location name or "ignore". */
export const PlaceAliasInputSchema = z
  .object({
    source_name: SourceNameSchema,
    public_land_id: z.number().int().positive().nullable().default(null),
    location_name: z.string().trim().min(1).max(300).nullable().default(null),
    ignore: z.boolean().default(false),
  })
  .refine(
    (a) => [a.public_land_id !== null, a.location_name !== null, a.ignore].filter(Boolean).length === 1,
    'Give a public land, a hunt location name, or ignore',
  );
export type PlaceAliasInput = z.infer<typeof PlaceAliasInputSchema>;

export const PlaceAliasUpdateSchema = z.intersection(
  PlaceAliasInputSchema,
  z.object({ version: z.number().int().positive() }),
);

/** Body of POST /api/admin/data/sources/:key/fetch. `season` is required for seasonal sources. */
export const FetchLoadBodySchema = z.object({
  season: z
    .number()
    .int()
    .min(2000)
    .refine((y) => y <= new Date().getFullYear() + 1, 'No data exists for a season that far ahead')
    .nullable()
    .default(null),
});

export const SourceKeyParamSchema = z.object({ key: z.enum(SOURCE_KEYS) });

/**
 * What a source's form edits: the CWD county list, the rut map, an acorn survey, the acorn route table, the bear summary, the Corps lakes and the trophy list. Widened (a union) as more sources get
 * forms; the adapter's own schema checks the body.
 */
export type SourceFormInput =
  CountyNoticeSet | RutSeed | MastSurvey | MastRoutesInput | BearLoad | CorpsLandsSeed | AntlersSeed;

/** `POST /sources/:key/form`: rows typed in the admin area, staged like any load. */
export const FormLoadBodySchema = z.object({
  season: z.number().int().min(2000).max(2200).nullable().default(null),
  input: z.unknown(),
});

/** The largest file staff may upload as a load (a JSON or CSV table, not a PDF). */
export const MAX_SOURCE_UPLOAD_BYTES = 2 * 1024 * 1024;

/**
 * `POST /sources/:key/upload` (multipart): a file staff upload as a load, plus the source's own text
 * fields (a CSV's map name and link, say); the adapter reads both.
 */
export const UploadLoadFormSchema = z.object({
  file: z
    .instanceof(File, { error: 'A file is required in the "file" field' })
    .refine((f) => f.size > 0, 'The file is empty')
    .refine((f) => f.size <= MAX_SOURCE_UPLOAD_BYTES, 'The file is larger than 2 MB'),
  season: z.coerce.number().int().min(2000).max(2200).optional(),
  source_key: z.string().trim().max(100).optional(),
  source_name: z.string().trim().max(300).optional(),
  source_url: z.string().trim().max(500).optional(),
});

/** `GET /sources/:key/current`: the input of the applied load a form starts from (null: none yet). */
export interface SourceCurrent {
  readonly input: SourceFormInput | null;
}

export const CurrentQuerySchema = z.object({
  season: z.coerce.number().int().min(2000).max(2200).optional(),
  /** Start from this load of the source instead (a staged PDF read to finish typing). */
  load: z.coerce.number().int().positive().optional(),
});

export const LoadListQuerySchema = z.object({
  season: z.coerce.number().int().min(2000).max(2200).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});
