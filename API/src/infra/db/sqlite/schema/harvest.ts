/**
 * SQLite tables for harvest sources, bear/turkey summaries, DNR info, acorn surveys, harvest stats, and trophy antlers.
 */
import { index, integer, primaryKey, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { hunts } from './hunts.js';
import { animals, counties, publicLands, weaponTypes } from './lands.js';

// ----- harvest around an area (domain/county-harvest.ts) -------------------

/** A published harvest/dataset source (bear PDFs, turkey Game Check, WMA info, acorn survey), stored as seed JSON. */
export const harvestSources = sqliteTable('harvest_sources', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  /** "ga-bear-pdf". */
  key: text('key').notNull().unique(),
  name: text('name').notNull(),
  url: text('url').notNull(),
  /** The whole seed file as loaded: start-up reloads the source when the committed file differs. */
  sourceJson: text('source_json').notNull(),
  /** ISO timestamp. */
  importedAt: text('imported_at').notNull(),
});

/** One county's legal harvest of one animal in one hunt year, as a source reports it. */
export const countyHarvest = sqliteTable(
  'county_harvest',
  {
    sourceId: integer('source_id')
      .notNull()
      .references(() => harvestSources.id, { onDelete: 'cascade' }),
    // No cascade: a county with harvest figures can't be deleted, only merged.
    countyId: integer('county_id')
      .notNull()
      .references(() => counties.id),
    seasonStartYear: integer('season_start_year').notNull(),
    animal: text('animal').notNull(),
    harvested: integer('harvested').notNull(),
    male: integer('male'),
    female: integer('female'),
    /** Compliance-adjusted total where the source gives one (deer, parked). */
    adjusted: real('adjusted'),
    /** Harvested on public land, where the source splits it (deer, parked). */
    publicLand: integer('public_land'),
  },
  (t) => [
    primaryKey({ columns: [t.sourceId, t.countyId, t.seasonStartYear, t.animal] }),
    index('county_harvest_county_idx').on(t.countyId),
  ],
);

/** DNR's summer turkey brood survey: hens and poults seen per physiographic region and year. */
export const turkeyBroods = sqliteTable(
  'turkey_broods',
  {
    sourceId: integer('source_id')
      .notNull()
      .references(() => harvestSources.id, { onDelete: 'cascade' }),
    region: text('region').notNull(),
    surveyYear: integer('survey_year').notNull(),
    hens: integer('hens').notNull(),
    poults: integer('poults').notNull(),
  },
  (t) => [primaryKey({ columns: [t.sourceId, t.region, t.surveyYear] })],
);

/** One public land's legal harvest of one animal in one hunt year from a non-check-in source (bear WMA table or Game Check turkey). */
export const landHarvest = sqliteTable(
  'land_harvest',
  {
    sourceId: integer('source_id')
      .notNull()
      .references(() => harvestSources.id, { onDelete: 'cascade' }),
    publicLandId: integer('public_land_id')
      .notNull()
      .references(() => publicLands.id, { onDelete: 'cascade' }),
    seasonStartYear: integer('season_start_year').notNull(),
    animal: text('animal').notNull(),
    harvested: integer('harvested').notNull(),
    /** Square miles the source used, for "per sq mi" (Game Check layers give it; null for bear). */
    areaSqMi: real('area_sq_mi'),
    /** The place as the source spells it ("Dukes Creek / Smithgall Woods"). */
    sourceName: text('source_name').notNull(),
  },
  (t) => [primaryKey({ columns: [t.sourceId, t.publicLandId, t.seasonStartYear, t.animal] })],
);

/**
 * What DNR says about a public land (its WMA_HuntingOpportunities layer): one row per land, replaced
 * with the source (`harvest_sources` key `ga-dnr-wma-info`).
 */
export const publicLandDnrInfo = sqliteTable('public_land_dnr_info', {
  publicLandId: integer('public_land_id')
    .primaryKey()
    .references(() => publicLands.id, { onDelete: 'cascade' }),
  sourceId: integer('source_id')
    .notNull()
    .references(() => harvestSources.id, { onDelete: 'cascade' }),
  camping: integer('camping', { mode: 'boolean' }).notNull(),
  ada: integer('ada', { mode: 'boolean' }).notNull(),
  boatRamp: integer('boat_ramp', { mode: 'boolean' }).notNull(),
  dnrUrl: text('dnr_url'),
  lodgingUrl: text('lodging_url'),
  /** DNR's name(s) for the land, "; "-separated. */
  sourceName: text('source_name').notNull(),
});

/**
 * One row of DNR's acorn survey (domain/mast.ts): a route, an ecoregion or the north Georgia total, in
 * one hunt year. Ratings are "Good" / "Fair" / "Poor", null where DNR left the cell blank.
 */
export const mastRatings = sqliteTable(
  'mast_ratings',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    sourceId: integer('source_id')
      .notNull()
      .references(() => harvestSources.id, { onDelete: 'cascade' }),
    seasonStartYear: integer('season_start_year').notNull(),
    /** 'route' | 'ecoregion' | 'total'. */
    kind: text('kind').notNull(),
    /** The route as printed, the ecoregion key, or "north_georgia". */
    name: text('name').notNull(),
    surveyedOn: text('surveyed_on').notNull(),
    pdfUrl: text('pdf_url').notNull(),
    whiteOak: text('white_oak'),
    redOak: text('red_oak'),
    chestnutOak: text('chestnut_oak'),
    totalOak: text('total_oak'),
    hickory: text('hickory'),
  },
  (t) => [uniqueIndex('mast_ratings_season_kind_name').on(t.seasonStartYear, t.kind, t.name)],
);

/** Which survey routes a public land shows: its own ('own') or a region route over its counties ('nearby'). */
export const mastRouteLands = sqliteTable(
  'mast_route_lands',
  {
    sourceId: integer('source_id')
      .notNull()
      .references(() => harvestSources.id, { onDelete: 'cascade' }),
    route: text('route').notNull(),
    publicLandId: integer('public_land_id')
      .notNull()
      .references(() => publicLands.id, { onDelete: 'cascade' }),
    /** 'own' | 'nearby'. */
    relation: text('relation').notNull(),
  },
  (t) => [primaryKey({ columns: [t.route, t.publicLandId] }), index('mast_route_lands_land').on(t.publicLandId)],
);

/** A region's legal harvest in one hunt year where the source gives no counties (bear zones "Central", "South"). */
export const regionHarvest = sqliteTable(
  'region_harvest',
  {
    sourceId: integer('source_id')
      .notNull()
      .references(() => harvestSources.id, { onDelete: 'cascade' }),
    /** "north", "central", "south". */
    region: text('region').notNull(),
    seasonStartYear: integer('season_start_year').notNull(),
    animal: text('animal').notNull(),
    harvested: integer('harvested').notNull(),
  },
  (t) => [primaryKey({ columns: [t.sourceId, t.region, t.seasonStartYear, t.animal] })],
);

// ----- harvest statistics ---------------------------------------------------

/**
 * Check-in results per hunt from the state's harvest summaries: one row per source row and animal.
 * The place is a public land, or a hunt location name for areas without one (at least one is set).
 * Hunts are matched through `harvest_stat_hunts`, rebuilt whenever a season's hunts are re-imported.
 */
export const harvestStats = sqliteTable(
  'harvest_stats',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    seasonStartYear: integer('season_start_year').notNull(),
    publicLandId: integer('public_land_id').references(() => publicLands.id, { onDelete: 'set null' }),
    locationName: text('location_name'),
    animalId: integer('animal_id')
      .notNull()
      .references(() => animals.id),
    weaponTypeId: integer('weapon_type_id')
      .notNull()
      .references(() => weaponTypes.id),
    /** Both null: the whole season for that weapon. */
    startDate: text('start_date'),
    endDate: text('end_date'),
    hunterNumber: integer('hunter_number').notNull(),
    /** Bucks; null for bears (no sex split in the source). */
    harvestedMale: integer('harvested_male'),
    /** Does; null for bears. */
    harvestedFemale: integer('harvested_female'),
    harvestedTotal: integer('harvested_total').notNull(),
    sourceObjectId: integer('source_object_id').notNull(),
    sourceWma: text('source_wma').notNull(),
    sourceHunt: text('source_hunt').notNull(),
    /** Label tags used to choose between hunts with the same dates (JSON array). */
    tagsJson: text('tags_json').notNull().default('[]'),
    /** ISO timestamp of the import. */
    fetchedAt: text('fetched_at').notNull(),
  },
  (t) => [
    uniqueIndex('harvest_stats_source_idx').on(t.sourceObjectId, t.animalId),
    index('harvest_stats_season_land_idx').on(t.seasonStartYear, t.publicLandId),
  ],
);

export const harvestStatHunts = sqliteTable(
  'harvest_stat_hunts',
  {
    harvestStatId: integer('harvest_stat_id')
      .notNull()
      .references(() => harvestStats.id, { onDelete: 'cascade' }),
    huntId: integer('hunt_id')
      .notNull()
      .references(() => hunts.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.harvestStatId, t.huntId] }), index('harvest_stat_hunts_hunt_idx').on(t.huntId)],
);

/**
 * What earlier seasons' statistics say about each hunt (one row per hunt with any; rebuilt whole by
 * `refreshHarvestHistory`): the latest matching season's figures and a success rate weighted toward
 * recent seasons. Kept 1:1 with hunts so search can sort on it.
 */
export const huntHarvestHistory = sqliteTable(
  'hunt_harvest_history',
  {
    huntId: integer('hunt_id')
      .primaryKey()
      .references(() => hunts.id, { onDelete: 'cascade' }),
    lastSeason: integer('last_season').notNull(),
    lastStatId: integer('last_stat_id').references(() => harvestStats.id, { onDelete: 'set null' }),
    lastHunters: integer('last_hunters').notNull(),
    lastHarvest: integer('last_harvest').notNull(),
    /** lastHarvest ÷ lastHunters. */
    lastSuccess: real('last_success'),
    /** Σ w·harvest ÷ Σ w·hunters over every matched earlier season. */
    avgSuccess: real('avg_success'),
    avgSeasons: integer('avg_seasons').notNull(),
    avgFirstSeason: integer('avg_first_season'),
    /** p₀: the typical rate for the animal and weapon the average leans toward (the Recommended sort's yardstick). */
    typicalSuccess: real('typical_success'),
    /**
     * The same figures counting bucks only (Deer seasons with a buck count; does never count): the
     * Trophy bucks + success sort. Null without buck history.
     */
    buckLastSeason: integer('buck_last_season'),
    buckLastHunters: integer('buck_last_hunters'),
    buckLastHarvest: integer('buck_last_harvest'),
    buckAvgSuccess: real('buck_avg_success'),
    buckAvgSeasons: integer('buck_avg_seasons'),
    buckTypicalSuccess: real('buck_typical_success'),
    /** ISO timestamp. */
    computedAt: text('computed_at').notNull(),
  },
  (t) => [
    index('hunt_harvest_history_last_success_idx').on(t.lastSuccess),
    index('hunt_harvest_history_avg_success_idx').on(t.avgSuccess),
  ],
);

// ----- trophy antlers (domain/antlers.ts) ----------------------------------

/**
 * A land's best buck: the applied list's row (origin `list`: kind `scored`, or `estimate` when listed
 * as one) and the app's own (origin `calculated`: kind `parent` or `estimate`, rewritten by
 * `refreshAntlerEstimates` whenever the list, the registry or the check-in summaries change).
 */
export const landAntlers = sqliteTable(
  'land_antlers',
  {
    publicLandId: integer('public_land_id')
      .notNull()
      .references(() => publicLands.id, { onDelete: 'cascade' }),
    /** list | calculated */
    origin: text('origin').notNull(),
    /** scored | parent | estimate */
    kind: text('kind').notNull(),
    /** Whole eighths of an inch (162 4/8 = 1300). */
    scoreEighths: integer('score_eighths').notNull(),
    nonTypical: integer('non_typical', { mode: 'boolean' }).notNull().default(false),
    /** `ANTLER_METHODS`; null when unknown. */
    method: text('method'),
    /** The list's name for the area, or the parent land's name. */
    sourceName: text('source_name'),
  },
  (t) => [primaryKey({ columns: [t.publicLandId, t.origin] })],
);

/** A county's record in the applied list (county-wide: it includes private land). */
export const countyAntlers = sqliteTable('county_antlers', {
  countyId: integer('county_id')
    .primaryKey()
    .references(() => counties.id),
  scoreEighths: integer('score_eighths').notNull(),
  nonTypical: integer('non_typical', { mode: 'boolean' }).notNull().default(false),
  method: text('method'),
});

/** One officially scored buck in the Georgia Deer Registry. Hunters' names are never stored. */
export const deerRegistry = sqliteTable(
  'deer_registry',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    countyId: integer('county_id')
      .notNull()
      .references(() => counties.id),
    scoreEighths: integer('score_eighths').notNull(),
    /** Null: the registry gives no record type. */
    nonTypical: integer('non_typical', { mode: 'boolean' }),
    method: text('method'),
    year: integer('year'),
  },
  (t) => [index('deer_registry_county_idx').on(t.countyId)],
);

/**
 * Staff's score for a land ("Trophy antlers" on the admin land page): it replaces the list's and the
 * app's. `base_*` is the list's row for the land when staff set it, which decides whether a later
 * list clashes (`clashOutcome`).
 */
export const publicLandAntlers = sqliteTable('public_land_antlers', {
  publicLandId: integer('public_land_id')
    .primaryKey()
    .references(() => publicLands.id, { onDelete: 'cascade' }),
  /** scored | estimate */
  kind: text('kind').notNull(),
  scoreEighths: integer('score_eighths').notNull(),
  nonTypical: integer('non_typical', { mode: 'boolean' }).notNull().default(false),
  method: text('method'),
  reason: text('reason').notNull(),
  /** The list's row when set (null: the list had none). */
  baseKind: text('base_kind'),
  baseScoreEighths: integer('base_score_eighths'),
  baseNonTypical: integer('base_non_typical', { mode: 'boolean' }),
  baseMethod: text('base_method'),
  updatedAt: text('updated_at').notNull(),
  /** The staff member's label at the time (their email). */
  updatedBy: text('updated_by'),
});
