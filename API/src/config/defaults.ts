/** Central defaults and tunables. Booklet-specific vocabulary lives in config/profiles/. */

export const DEFAULT_GEMINI_MODELS: readonly string[] = [
  'gemini-3.8-flash',
  'gemini-3.6-flash',
  'gemini-3.1-flash-lite',
];

/** Free-tier requests-per-minute per model; override with GEMINI_RPM. */
export const DEFAULT_GEMINI_RPM: Readonly<Record<string, number>> = {
  'gemini-3.8-flash': 5,
  'gemini-3.6-flash': 5,
  'gemini-3.1-flash-lite': 15,
};

export const DEFAULT_LOCATIONS_CSV = 'data/ga-locations-2026.csv';
/** Committed hunt data, one verified hunt year per file (see infra/data/seed-files.ts). */
export const DEFAULT_SEED_DIR = 'seed';

/** Local SQLite file (WAL mode adds -wal / -shm files beside it). */
export const DEFAULT_DATABASE_URL = 'sqlite:data/hunts.db';

/** The Web workspace's production build, relative to the API folder. */
export const DEFAULT_WEB_DIST = '../Web/dist';

/** A 429 asking us to wait longer than this is treated as an exhausted (daily) quota. */
export const QUOTA_EXHAUSTED_THRESHOLD_SECONDS = 60;

/** Max retries for transient 503/overload errors per model before rotating. */
export const MAX_TRANSIENT_RETRIES = 2;

/** Georgia DNR "WMA Hunt Summaries" feature layer (public, read through its REST query endpoint). */
export const DEFAULT_HARVEST_STATS_URL =
  'https://services6.arcgis.com/9QlSLDqa0P1cHLhu/arcgis/rest/services/survey123_b69715a8dac447ef94e591bcfaebe031_stakeholder/FeatureServer/0';

/** Requests per minute to the harvest summaries service: deliberately slow (one every 15 s). */
export const DEFAULT_HARVEST_STATS_RPM = 4;
