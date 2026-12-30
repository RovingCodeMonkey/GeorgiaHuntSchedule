import type { AppConfig } from '../config/env.js';
import type { SignedInSession } from '../domain/auth.js';
import type { AuthService } from '../infra/auth/index.js';
import type { BookletProfile } from '../config/profile.js';
import type { SourceProbes } from '../domain/data-checks.js';
import type { SourceArchive } from '../domain/data-sources.js';
import type { TurkeySource } from '../domain/county-harvest.js';
import type { LandOutlineSource } from '../domain/land-outlines.js';
import type { WmaInfoSource } from '../domain/wma-info.js';
import type { HarvestSource } from '../domain/harvest.js';
import type { HuntExporter } from '../domain/hunt-export.js';
import type { PhotoStore } from '../domain/photos.js';
import type { Pusher } from '../domain/push.js';
import type { SharePictures } from '../domain/share-picture.js';
import type { LlmProvider } from '../infra/llm/index.js';
import type { Logger } from '../lib/logger.js';
import type { Stores } from '../domain/stores.js';
import type { StaffJobs } from '../services/jobs.js';
import type { DueTimer } from '../services/trips/due-timer.js';
import type { PhotoDeleter } from '../services/photos/deleter.js';
import type { TripLiveHub } from '../services/trips/live.js';
import type { MessageRateLimiter } from '../services/trips/message-limit.js';
import type { CacheState, ResponseCache } from './response-cache.js';

/** Everything route handlers need, injected once at startup (and replaceable in tests). */
export interface AppDeps {
  readonly config: AppConfig;
  readonly logger: Logger;
  readonly profile: BookletProfile;
  /** Whether there is one, and its name: a booklet import's thread makes its own. */
  readonly llm: LlmProvider | null;
  /** Database access (hunts, public lands). */
  readonly stores: Stores;
  /** Sign-in and the admin area; absent or null when BETTER_AUTH_SECRET is unset (all of it 404s). */
  readonly auth?: AuthService | null;
  /** The state's harvest summaries; absent or null when harvest imports are off (HARVEST_STATS_URL=off). */
  readonly harvestSource?: HarvestSource | null;
  /** DNR's Game Check turkey layers; absent or null when fetches are off. */
  readonly turkeySource?: TurkeySource | null;
  /** DNR's property layer; absent or null when fetches are off. */
  readonly wmaInfoSource?: WmaInfoSource | null;
  /** DNR's hunting map, its 2018 layer and PAD-US (land outlines); absent or null when fetches are off. */
  readonly landOutlineSource?: LandOutlineSource | null;
  /** Raw files behind data loads, and booklet PDFs with their page pictures; absent or null: not kept (tests). */
  readonly sourceArchive?: SourceArchive | null;
  /** Runs staff's imports and land outline fetches in the background; absent or null: none can be started (tests). */
  readonly jobs?: StaffJobs | null;
  /** The daily check's requests; absent or null: sources aren't checked here (DATA_CHECKS off). */
  readonly sourceProbes?: SourceProbes | null;
  /** Builds hunt downloads in worker threads; absent or null: built in the request (tests only). */
  readonly huntExporter?: HuntExporter | null;
  /** Draws the pictures shared links show; absent or null: links have none (tests). */
  readonly sharePictures?: SharePictures | null;
  /** Sends notifications to phones; absent or null: the site offers none (no VAPID keys). */
  readonly pusher?: Pusher | null;
  /** Watches for people overdue on trips; `/health` fails when it stopped. Absent or null: not watched here (tests). */
  readonly dueTimer?: Pick<DueTimer, 'healthy'> | null;
  /** Live trip WebSocket hub; absent or null in tests that don't mount sockets. */
  readonly tripLive?: TripLiveHub | null;
  /** Shared 30/min message rate limiter across HTTP and WebSocket paths. */
  readonly messageLimiter?: MessageRateLimiter;
  /** Trip photo storage (S3 in production, local folder otherwise). */
  readonly photoStore?: PhotoStore | null;
  /** Background drainer for `photo_deletes`. */
  readonly photoDeleter?: PhotoDeleter | null;
}

export interface AppEnv {
  Variables: {
    deps: AppDeps;
    requestId: string;
    log: Logger;
    /** Finished public answers, for this app (`cachedJson`). */
    responseCache: ResponseCache;
    /** Set by the routes that use it, for the request log. */
    cacheState?: CacheState;
    /** Set by `requireSession` / `requirePermission`. */
    session: SignedInSession;
  };
}
