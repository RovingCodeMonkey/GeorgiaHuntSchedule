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

/** Raw files behind data loads (domain/data-sources.ts `SourceArchive`), git-ignored. */
export const DEFAULT_SOURCE_ARCHIVE_DIR = 'data/source-archive';

/** Trip photos folder for development, tests, and e2e (git-ignored). */
export const DEFAULT_TRIP_PHOTOS_DIR = 'data/trip-photos';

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

/** Georgia DNR Game Check turkey layers: 0 per county, 1 per WMA (the Turkey Harvest Map dashboard's). */
export const TURKEY_HARVEST_URL =
  'https://services6.arcgis.com/9QlSLDqa0P1cHLhu/arcgis/rest/services/Turkey_Harvest_Update_Layers/FeatureServer';

/** Georgia DNR's summer turkey brood survey, per physiographic region and year. */
export const TURKEY_BROOD_URL =
  'https://services6.arcgis.com/9QlSLDqa0P1cHLhu/arcgis/rest/services/Public_Turkey_Poult_Summary/FeatureServer/0';

/** Georgia DNR's property layer: camping, ADA access, boat ramp and DNR's page per WMA, VPA and park. */
export const WMA_INFO_URL =
  'https://services6.arcgis.com/9QlSLDqa0P1cHLhu/arcgis/rest/services/WMA_HuntingOpportunities/FeatureServer/0';

/**
 * Georgia DNR's hunting map (the Interactive Hunting Map's service): layer 14 Boundary (properties and
 * their tracts), 16 Designated_Areas (archery blocks, no-hunting zones…), 17 Dove_Fields. The first
 * source of land outlines.
 */
export const DNR_HUNTING_MAP_URL =
  'https://services6.arcgis.com/9QlSLDqa0P1cHLhu/arcgis/rest/services/WRD_WMA_Public/FeatureServer';

/** Georgia DNR's managed lands (polygons, "dnr18b", 2018): outlines the hunting map lacks. */
export const DNR_LANDS_URL =
  'https://services6.arcgis.com/9QlSLDqa0P1cHLhu/arcgis/rest/services/GADNR_Managed_Lands/FeatureServer/0';

/** USGS PAD-US 4.1, fee layer (public domain): outlines DNR's layer lacks (federal land, newer WMAs). */
export const PADUS_URL = 'https://edits.nationalmap.gov/arcgis/rest/services/PAD-US/PAD_US_4_1/MapServer/0';

/**
 * The US Fish and Wildlife Service's National Realty Tracts, simplified (FWS Division of Realty): each
 * refuge's land by interest type. Outlines of the national wildlife refuges, better than PAD-US where a
 * refuge sits on another agency's land (Eufaula on the Corps' Walter F. George Lake).
 */
export const FWS_REALTY_URL =
  'https://services.arcgis.com/QVENGdaPbd4LUkLV/arcgis/rest/services/FWSInterest_Simplified_Authoritative/FeatureServer/0';

/**
 * The Department of Defense's Military Installations, Ranges, and Training Areas (MIRTA, public domain;
 * Esri's federal data copy): army posts, whose land PAD-US leaves out.
 */
export const MIRTA_URL =
  'https://services2.arcgis.com/FiaPA4ga0iQKduv3/arcgis/rest/services/MIRTA_Polygons_A_view/FeatureServer/0';

/** USACE's reservoirs (`usace_rez`, conservation pools): the lake taken out of a Corps land's outline. */
export const USACE_RESERVOIRS_URL =
  'https://services7.arcgis.com/n1YM8pTrFmm7L4hs/arcgis/rest/services/usace_rez/FeatureServer/0';

/** USACE's recreation areas (parks, campgrounds, ramps; no hunting): taken out of a Corps land's outline. */
export const USACE_RECREATION_URL =
  'https://services7.arcgis.com/n1YM8pTrFmm7L4hs/arcgis/rest/services/usace_recreation_areas/FeatureServer/0';

/** Where DNR publishes the turkey figures for people (the source link shown with them). */
export const TURKEY_DASHBOARD_URL = 'https://gadnrwrd.maps.arcgis.com/apps/dashboards/6b454d3ca57044848222998c06412b9b';

/** Requests per minute to the harvest summaries service: deliberately slow (one every 15 s). */
export const DEFAULT_HARVEST_STATS_RPM = 4;

/** Requests per minute to DNR's web pages (the daily check of the CWD page): one every 30 s. */
export const DEFAULT_DNR_WEB_RPM = 2;

/** Georgia DNR's CWD page: the Management Area's counties, as DNR announces them. */
export const CWD_PAGE_URL = 'https://georgiawildlife.com/CWD';
