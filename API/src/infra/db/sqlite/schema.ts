/**
 * SQLite schema (Drizzle). Table and column names are snake_case.
 * Dates are ISO "YYYY-MM-DD" text so range comparisons are plain string
 * comparisons — the same queries work against a Postgres `date` column.
 *
 * Not modelled here: the R*Tree virtual table `public_land_geometry_rtree` and its
 * sync triggers, which live in a custom migration (drizzle/sqlite).
 */
import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';
import { user } from './auth-schema.js';

export const imports = sqliteTable('imports', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  seasonStartYear: integer('season_start_year').notNull(),
  sourceFile: text('source_file').notNull(),
  fileSha256: text('file_sha256').notNull(),
  /** ISO timestamp. */
  importedAt: text('imported_at').notNull(),
  rowsInserted: integer('rows_inserted').notNull().default(0),
  rowsReplaced: integer('rows_replaced').notNull().default(0),
  /** Earlier booklet rows this import updated in place (same id, new values). */
  rowsUpdated: integer('rows_updated').notNull().default(0),
  llmCalls: integer('llm_calls').notNull().default(0),
  warningsJson: text('warnings_json').notNull().default('[]'),
});

// ----- lookups --------------------------------------------------------------

export const animals = sqliteTable('animals', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull().unique(),
});

export const weaponTypes = sqliteTable('weapon_types', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull().unique(),
});

export const counties = sqliteTable('counties', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull().unique(),
});

/** Canonical specification tags only ("Quota", "Bonus", …). */
export const specifications = sqliteTable('specifications', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull().unique(),
});

/** Deer zone colours ("Green", "Orange"). */
export const zones = sqliteTable('zones', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull().unique(),
});

// ----- public lands ---------------------------------------------------------

export const publicLands = sqliteTable('public_lands', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull().unique(),
  /** `areaKey(name)`: identity used to match booklet spellings. */
  nameKey: text('name_key').notNull().unique(),
  locationType: text('location_type'),
  /** Optimistic concurrency: every change adds one; staff edits must name the version they read. */
  version: integer('version').notNull().default(1),
  /** Where the land came from (`LAND_ORIGINS`): "owner", "dnr", "fws", "dod", "pad-us", "corps" or "staff". */
  origin: text('origin').notNull().default('owner'),
});

/**
 * Name keys `seed/public-lands.json` has added (or found) once: start-up never adds them again, so a
 * land staff renamed or deleted stays that way.
 */
export const seededLandKeys = sqliteTable('seeded_land_keys', {
  key: text('key').primaryKey(),
  /** ISO timestamp. */
  seededAt: text('seeded_at').notNull(),
});

export const publicLandGeometries = sqliteTable(
  'public_land_geometries',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    publicLandId: integer('public_land_id')
      .notNull()
      .references(() => publicLands.id, { onDelete: 'cascade' }),
    /** GeoJSON geometry type: Point, MultiPoint, Polygon, MultiPolygon. */
    kind: text('kind').notNull(),
    /** GeoJSON geometry (WGS84). */
    geojson: text('geojson').notNull(),
    /** Where it came from: "csv" for the locations file, "seed" for published outlines, else the imported file name. */
    source: text('source').notNull(),
    minLat: real('min_lat').notNull(),
    maxLat: real('max_lat').notNull(),
    minLon: real('min_lon').notNull(),
    maxLon: real('max_lon').notNull(),
  },
  (t) => [index('public_land_geometries_land_idx').on(t.publicLandId, t.source)],
);

export const publicLandZones = sqliteTable(
  'public_land_zones',
  {
    publicLandId: integer('public_land_id')
      .notNull()
      .references(() => publicLands.id, { onDelete: 'cascade' }),
    zoneId: integer('zone_id')
      .notNull()
      .references(() => zones.id),
  },
  (t) => [primaryKey({ columns: [t.publicLandId, t.zoneId] })],
);

export const publicLandCounties = sqliteTable(
  'public_land_counties',
  {
    publicLandId: integer('public_land_id')
      .notNull()
      .references(() => publicLands.id, { onDelete: 'cascade' }),
    countyId: integer('county_id')
      .notNull()
      .references(() => counties.id),
  },
  (t) => [
    primaryKey({ columns: [t.publicLandId, t.countyId] }),
    index('public_land_counties_county_idx').on(t.countyId),
  ],
);

/** Animals generally available at a public land (union of imported hunts). */
export const publicLandAnimals = sqliteTable(
  'public_land_animals',
  {
    publicLandId: integer('public_land_id')
      .notNull()
      .references(() => publicLands.id, { onDelete: 'cascade' }),
    animalId: integer('animal_id')
      .notNull()
      .references(() => animals.id),
  },
  (t) => [primaryKey({ columns: [t.publicLandId, t.animalId] })],
);

// ----- hunts ----------------------------------------------------------------

export const hunts = sqliteTable(
  'hunts',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    importId: integer('import_id')
      .notNull()
      .references(() => imports.id),
    seasonStartYear: integer('season_start_year').notNull(),
    locationType: text('location_type').notNull(),
    locationName: text('location_name').notNull(),
    publicLandId: integer('public_land_id').references(() => publicLands.id, { onDelete: 'set null' }),
    animalId: integer('animal_id')
      .notNull()
      .references(() => animals.id),
    weaponTypeId: integer('weapon_type_id')
      .notNull()
      .references(() => weaponTypes.id),
    startDate: text('start_date'),
    endDate: text('end_date'),
    /** Full specification text, including derived "Quota: 300" / "Days: Wed, Sat". */
    specificationsText: text('specifications_text').notNull(),
    bagLimitNotes: text('bag_limit_notes').notNull(),
    sourcePage: integer('source_page').notNull(),
    sourceText: text('source_text').notNull(),
    /**
     * "import" (from a booklet), "manual" (added or edited by staff; re-imports keep it),
     * "hog-rule" (a feral hog hunt made from the land's other seasons, `domain/feral-hogs.ts`) or
     * "corps-rule" (a Corps of Engineers lake's hunt made from Georgia's seasons, `domain/corps.ts`).
     */
    origin: text('origin').notNull().default('import'),
    /** Optimistic concurrency: every change adds one; staff edits must name the version they read. */
    version: integer('version').notNull().default(1),
    /** ISO timestamp of the last staff edit. */
    editedAt: text('edited_at'),
    /** Who made the last staff edit (their email at the time). */
    editedBy: text('edited_by'),
    /** The booklet's version a staff row was edited from (JSON), so staff can revert to it. */
    importedJson: text('imported_json'),
    /**
     * A staff row's newer booklet version (JSON), from the latest import that covered it, waiting for
     * staff to use it or keep their own values. Only the most recent is kept.
     */
    pendingImportJson: text('pending_import_json'),
    pendingImportId: integer('pending_import_id').references(() => imports.id),
    /** The last booklet version staff chose not to use (JSON): the same version isn't offered again. */
    pendingDismissedJson: text('pending_dismissed_json'),
  },
  (t) => [
    index('hunts_match_idx').on(t.seasonStartYear, t.locationType, t.locationName, t.animalId, t.weaponTypeId),
    index('hunts_public_land_idx').on(t.publicLandId),
    // Search: date-window overlap and location-name filters.
    index('hunts_dates_idx').on(t.startDate, t.endDate),
    index('hunts_location_name_idx').on(t.locationName),
    index('hunts_season_animal_origin_idx').on(t.seasonStartYear, t.animalId, t.origin),
    index('hunts_import_idx').on(t.importId),
  ],
);

export const huntCounties = sqliteTable(
  'hunt_counties',
  {
    huntId: integer('hunt_id')
      .notNull()
      .references(() => hunts.id, { onDelete: 'cascade' }),
    countyId: integer('county_id')
      .notNull()
      .references(() => counties.id),
  },
  (t) => [
    primaryKey({ columns: [t.huntId, t.countyId] }),
    index('hunt_counties_county_hunt_idx').on(t.countyId, t.huntId),
  ],
);

export const huntSpecifications = sqliteTable(
  'hunt_specifications',
  {
    huntId: integer('hunt_id')
      .notNull()
      .references(() => hunts.id, { onDelete: 'cascade' }),
    specificationId: integer('specification_id')
      .notNull()
      .references(() => specifications.id),
  },
  (t) => [
    primaryKey({ columns: [t.huntId, t.specificationId] }),
    index('hunt_specifications_spec_hunt_idx').on(t.specificationId, t.huntId),
  ],
);

/** The seasons a generated hog row (`hunts.origin = 'hog-rule'`) was made from. */
export const huntHogSources = sqliteTable(
  'hunt_hog_sources',
  {
    huntId: integer('hunt_id')
      .notNull()
      .references(() => hunts.id, { onDelete: 'cascade' }),
    sourceHuntId: integer('source_hunt_id')
      .notNull()
      .references(() => hunts.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.huntId, t.sourceHuntId] }), index('hunt_hog_sources_source_idx').on(t.sourceHuntId)],
);

/**
 * Staff's feral hog marks: a whole land (`location_name` '') or one of its sections (a booklet
 * location name) has hogs or not. A section's mark overrides the land's; without either the
 * booklet's evidence decides (`domain/feral-hogs.ts`).
 */
export const landFeralHogs = sqliteTable(
  'land_feral_hogs',
  {
    publicLandId: integer('public_land_id')
      .notNull()
      .references(() => publicLands.id, { onDelete: 'cascade' }),
    locationName: text('location_name').notNull(),
    status: text('status', { enum: ['yes', 'no'] }).notNull(),
    note: text('note'),
    /** ISO timestamp. */
    updatedAt: text('updated_at').notNull(),
    /** The staff member's label at the time (their email), or "seed". */
    updatedBy: text('updated_by'),
  },
  (t) => [primaryKey({ columns: [t.publicLandId, t.locationName] })],
);

/**
 * Corps of Engineers projects (`domain/corps.ts`, the `corps-lands` data source): each project's
 * permit, rules and allowed hunts as JSON, on the public land named in it (null when no land has
 * that name, or the land was deleted).
 */
export const corpsProjects = sqliteTable(
  'corps_projects',
  {
    key: text('key').primaryKey(),
    publicLandId: integer('public_land_id').references(() => publicLands.id, { onDelete: 'set null' }),
    /** The project as stored in `seed/corps-lands.json` (`CorpsProjectSchema`). */
    projectJson: text('project_json').notNull(),
    /** The project's place in the file. */
    position: integer('position').notNull(),
  },
  (t) => [index('corps_projects_land_idx').on(t.publicLandId)],
);

// ----- zone maps (the Statewide county map) ---------------------------------

/**
 * One layer of zones in one hunt year ("deer-zones", "bear-zones"), read from the booklet by
 * `npm run extract-zones` or loaded from the seed files.
 */
export const zoneMaps = sqliteTable(
  'zone_maps',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    seasonStartYear: integer('season_start_year').notNull(),
    layer: text('layer').notNull(),
    sourceFile: text('source_file').notNull(),
    sourcePage: integer('source_page').notNull(),
    /** ISO timestamp. */
    importedAt: text('imported_at').notNull(),
  },
  (t) => [uniqueIndex('zone_maps_season_layer_idx').on(t.seasonStartYear, t.layer)],
);

/** A zone of a zone map: its name ("Cyan", "Northern"), colour and hunt location name. */
export const zoneMapZones = sqliteTable(
  'zone_map_zones',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    zoneMapId: integer('zone_map_id')
      .notNull()
      .references(() => zoneMaps.id, { onDelete: 'cascade' }),
    /** Order in the legend. */
    position: integer('position').notNull(),
    name: text('name').notNull(),
    /** "#rrggbb". */
    color: text('color').notNull(),
    locationName: text('location_name').notNull(),
  },
  (t) => [uniqueIndex('zone_map_zones_name_idx').on(t.zoneMapId, t.name)],
);

export const zoneMapCounties = sqliteTable(
  'zone_map_counties',
  {
    zoneId: integer('zone_id')
      .notNull()
      .references(() => zoneMapZones.id, { onDelete: 'cascade' }),
    countyId: integer('county_id')
      .notNull()
      .references(() => counties.id),
  },
  (t) => [primaryKey({ columns: [t.zoneId, t.countyId] }), index('zone_map_counties_county_idx').on(t.countyId)],
);

/** A published rut map (today: GA DNR/UGA's). Seeded from `seed/rut-ga.json`; the latest import is the one used. */
export const rutSources = sqliteTable('rut_sources', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  /** "ga-dnr-dvc-2015". */
  key: text('key').notNull().unique(),
  name: text('name').notNull(),
  url: text('url').notNull(),
  /** The whole source block as given (method, note, PDF link), so an export writes it back. */
  sourceJson: text('source_json').notNull(),
  /** ISO timestamp. */
  importedAt: text('imported_at').notNull(),
});

/** One county's peak rut week in a source. The week repeats every year, so it is month-day only. */
export const countyRut = sqliteTable(
  'county_rut',
  {
    sourceId: integer('source_id')
      .notNull()
      .references(() => rutSources.id, { onDelete: 'cascade' }),
    // No cascade: a county with rut data can't be deleted, only merged.
    countyId: integer('county_id')
      .notNull()
      .references(() => counties.id),
    /** "MM-DD", the first day of the peak week. */
    peakStart: text('peak_start').notNull(),
    /** Fewer than 100 collisions behind it (asterisked on the DNR map). */
    lowSample: integer('low_sample', { mode: 'boolean' }).notNull().default(false),
  },
  (t) => [primaryKey({ columns: [t.sourceId, t.countyId] }), index('county_rut_county_idx').on(t.countyId)],
);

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

/**
 * Each county's area in square miles, from its outline (`seed/ga-counties.geojson`), so every
 * harvest source divides by the same number. Filled at start-up for counties that lack one; a
 * county's row goes with it (merged-away counties take theirs along, the target keeps its own).
 */
export const countyAreas = sqliteTable('county_areas', {
  countyId: integer('county_id')
    .primaryKey()
    .references(() => counties.id, { onDelete: 'cascade' }),
  areaSqMi: real('area_sq_mi').notNull(),
});

/**
 * A county's region of one kind ("physio": DNR's physiographic region, which the turkey brood
 * survey reports by). Goes with its county.
 */
export const countyRegions = sqliteTable(
  'county_regions',
  {
    countyId: integer('county_id')
      .notNull()
      .references(() => counties.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    region: text('region').notNull(),
  },
  (t) => [primaryKey({ columns: [t.countyId, t.kind] })],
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
 * Staff's own amenities for a land ("Set by staff" on the admin land page): they replace DNR's for
 * that land, and a re-fetch of DNR's layer never touches them.
 */
export const publicLandAmenities = sqliteTable('public_land_amenities', {
  publicLandId: integer('public_land_id')
    .primaryKey()
    .references(() => publicLands.id, { onDelete: 'cascade' }),
  camping: integer('camping', { mode: 'boolean' }).notNull(),
  ada: integer('ada', { mode: 'boolean' }).notNull(),
  boatRamp: integer('boat_ramp', { mode: 'boolean' }).notNull(),
  dnrUrl: text('dnr_url'),
  lodgingUrl: text('lodging_url'),
  updatedAt: text('updated_at').notNull(),
  /** The staff member's label at the time (their email). */
  updatedBy: text('updated_by'),
});

/**
 * A public land flagged New or Expanded from a hunt year on (domain/land-changes.ts). Rows with origin
 * `import` are worked out from the hunt years held (`services/land-changes.ts`) and replaced on every
 * run, except that a dismissal stays; staff rows are only changed by staff.
 */
export const publicLandChanges = sqliteTable(
  'public_land_changes',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    publicLandId: integer('public_land_id')
      .notNull()
      .references(() => publicLands.id, { onDelete: 'cascade' }),
    /** The first hunt year the change applies to. */
    seasonStartYear: integer('season_start_year').notNull(),
    /** "new" or "expanded". */
    kind: text('kind').notNull(),
    acresBefore: integer('acres_before'),
    acresAfter: integer('acres_after'),
    /** One line shown in the badge's popover. */
    note: text('note'),
    /** DNR's announcement or rule. */
    sourceUrl: text('source_url'),
    /** "import" (found by the rule) or "staff" (added by hand). */
    origin: text('origin').notNull(),
    /** ISO timestamp: staff removed the flag. */
    dismissedAt: text('dismissed_at'),
    dismissedBy: text('dismissed_by'),
    /** ISO timestamp: staff looked at an import flag (kept or removed it). */
    reviewedAt: text('reviewed_at'),
    createdAt: text('created_at').notNull(),
    version: integer('version').notNull().default(1),
  },
  (t) => [
    uniqueIndex('public_land_changes_land_season_kind').on(t.publicLandId, t.seasonStartYear, t.kind),
    index('public_land_changes_season_idx').on(t.seasonStartYear),
  ],
);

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

/**
 * Each public land's EPA ecoregion at its map point (`seed/ga-ecoregions.geojson`), recomputed at every
 * start (`seedLandEcoregions`). Lands without a point have no row.
 */
export const landEcoregions = sqliteTable('land_ecoregions', {
  publicLandId: integer('public_land_id')
    .primaryKey()
    .references(() => publicLands.id, { onDelete: 'cascade' }),
  /** Level III code, "66". */
  l3Code: text('l3_code').notNull(),
  /** Level IV code, "66d". */
  l4Code: text('l4_code').notNull(),
});

// ----- land outlines (domain/land-outlines.ts) -------------------------------

/**
 * A land's published outline from `seed/land-shapes.geojson`, kept even while staff hide or replace
 * it, so it can be restored. The shown copy is the land's `seed` rows in `public_land_geometries`.
 */
export const publicLandOutlines = sqliteTable('public_land_outlines', {
  publicLandId: integer('public_land_id')
    .primaryKey()
    .references(() => publicLands.id, { onDelete: 'cascade' }),
  /** "ga-dnr-wma", "ga-dnr", "fws", "dod", "pad-us", or "usace". */
  source: text('source').notNull(),
  /** The source's own name(s) for the shapes. */
  sourceName: text('source_name').notNull(),
  /** "own", "parent", "split", "corps", "outside", "corps-areas", or "corps-approx". */
  basis: text('basis').notNull(),
  /** For `parent` and `split`: what the outline really shows. */
  parent: text('parent'),
  /** GeoJSON MultiPolygon (WGS84). */
  geojson: text('geojson').notNull(),
  /** Staff removed it: start-up and reloads leave the land without it until staff restore it. */
  hiddenByStaff: integer('hidden_by_staff', { mode: 'boolean' }).notNull().default(false),
  /** ISO timestamp. */
  hiddenAt: text('hidden_at'),
});

/** DNR's designated areas and USACE Corps hunting areas inside a land (`seed/land-areas.geojson`), drawn on the area page. */
export const publicLandAreas = sqliteTable(
  'public_land_areas',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    publicLandId: integer('public_land_id')
      .notNull()
      .references(() => publicLands.id, { onDelete: 'cascade' }),
    /** Published name for the area, when it has one. */
    name: text('name'),
    /** Published designation ("No Hunting Zone", "Hunting area", etc.). */
    designation: text('designation').notNull(),
    /** GeoJSON MultiPolygon (WGS84). */
    geojson: text('geojson').notNull(),
  },
  (t) => [index('public_land_areas_land_idx').on(t.publicLandId)],
);

// ----- booklet excerpts (domain/booklet.ts) ----------------------------------

/** The booklet a hunt year's excerpts were read from, and the seed file's hash when loaded from one. */
export const bookletSources = sqliteTable('booklet_sources', {
  seasonStartYear: integer('season_start_year').primaryKey(),
  file: text('file').notNull(),
  sha256: text('sha256').notNull(),
  /** `seed/booklet-YYYY.json`'s hash when the excerpts came from it; null after an import. */
  seedSha256: text('seed_sha256'),
  /** ISO timestamp. */
  loadedAt: text('loaded_at').notNull(),
});

/** One listing or statewide table as the booklet prints it (`BookletExcerpt` as JSON). */
export const bookletExcerpts = sqliteTable(
  'booklet_excerpts',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    seasonStartYear: integer('season_start_year')
      .notNull()
      .references(() => bookletSources.seasonStartYear, { onDelete: 'cascade' }),
    /** The listing's area key, or `table:<page>:<n>`. */
    key: text('key').notNull(),
    /** The listing's location type; null for a table. */
    locationType: text('location_type'),
    title: text('title').notNull(),
    pageFrom: integer('page_from').notNull(),
    pageTo: integer('page_to').notNull(),
    bodyJson: text('body_json').notNull(),
  },
  (t) => [uniqueIndex('booklet_excerpts_key_idx').on(t.seasonStartYear, t.key)],
);

/**
 * A booklet hunt's lines in an excerpt, by the hunt's identity (never its id: ids differ between databases).
 * Read with the hunt: a booklet row by its own values, a staff row by the booklet values it was edited from.
 */
export const bookletLinks = sqliteTable(
  'booklet_links',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    seasonStartYear: integer('season_start_year').notNull(),
    excerptId: integer('excerpt_id')
      .notNull()
      .references(() => bookletExcerpts.id, { onDelete: 'cascade' }),
    locationType: text('location_type').notNull(),
    locationName: text('location_name').notNull(),
    animal: text('animal').notNull(),
    weaponType: text('weapon_type').notNull(),
    startDate: text('start_date'),
    endDate: text('end_date'),
    /** Line indexes in the excerpt (row indexes for a table), as JSON. */
    linesJson: text('lines_json').notNull(),
  },
  (t) => [
    index('booklet_links_name_idx').on(t.seasonStartYear, t.locationName),
    index('booklet_links_excerpt_idx').on(t.excerptId),
  ],
);

/**
 * The booklet page pictures stored for a hunt year (`domain/booklet-pages.ts`): the WebP files live in the
 * source archive under the PDF's hash (`booklet/<sha256>/page-NNN.webp`); these rows say which. Not tied to
 * `booklet_sources`: the excerpts reload from their seed while the pictures stay.
 */
export const bookletPages = sqliteTable(
  'booklet_pages',
  {
    seasonStartYear: integer('season_start_year').notNull(),
    /** PDF page number, from 1. */
    page: integer('page').notNull(),
    /** The PDF the picture was drawn from. */
    sha256: text('sha256').notNull(),
    /** Picture size in pixels. */
    width: integer('width').notNull(),
    height: integer('height').notNull(),
    /** The WebP file's size. */
    bytes: integer('bytes').notNull(),
  },
  (t) => [primaryKey({ columns: [t.seasonStartYear, t.page] })],
);

/** A large committed seed file's hash when last loaded, so start-up reloads it only when it changes. */
export const seedFiles = sqliteTable('seed_files', {
  /** Hash/version key: "land-shapes", "land-areas", "public-lands", "hog-rule", "corps-rule", "land-links", "land-ecoregions", or a hunt year's "hunts-YYYY". */
  key: text('key').primaryKey(),
  sha256: text('sha256').notNull(),
  /** ISO timestamp. */
  loadedAt: text('loaded_at').notNull(),
});

// ----- data sources (domain/data-sources.ts) --------------------------------

/**
 * One attempt to load a data source (a season of it, for seasonal ones): staged with a preview, then
 * applied or discarded. Append-only apart from `status`, the preview (re-run on request) and the
 * applied fields. Keeps the normalised input, never the rows it became: applying is a function of
 * the input plus our current lands and aliases.
 */
export const dataLoads = sqliteTable(
  'data_loads',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    /** "wma-summaries", … (`SOURCE_KEYS`). */
    sourceKey: text('source_key').notNull(),
    /** The hunt year it covers; null for sources without one. */
    seasonStartYear: integer('season_start_year'),
    /** fetch | upload | form | seed | restore | auto */
    origin: text('origin').notNull(),
    /** staged | applied | discarded | superseded */
    status: text('status').notNull(),
    /** The applied load the preview was computed against; apply refuses when another was applied since. */
    baseLoadId: integer('base_load_id'),
    sourceUrl: text('source_url'),
    fileName: text('file_name'),
    fileSha256: text('file_sha256'),
    /** SHA-256 of the input as the adapter hashes it: an unchanged source stages nothing. */
    inputSha256: text('input_sha256').notNull(),
    /** Raw files behind it in the source archive: JSON array of keys. */
    archiveKeysJson: text('archive_keys_json').notNull().default('[]'),
    inputJson: text('input_json').notNull(),
    previewJson: text('preview_json').notNull(),
    /** ISO timestamps. */
    createdAt: text('created_at').notNull(),
    createdBy: text('created_by'),
    createdByLabel: text('created_by_label'),
    appliedAt: text('applied_at'),
    appliedBy: text('applied_by'),
    appliedByLabel: text('applied_by_label'),
    /** Restore: the load whose input this one re-applies. */
    restoredFrom: integer('restored_from'),
    /** Staff's answers to the load's clashes (`ClashChoices` JSON, trophy antlers); null: none given. */
    choicesJson: text('choices_json'),
  },
  (t) => [index('data_loads_source_idx').on(t.sourceKey, t.seasonStartYear, t.id)],
);

/**
 * The daily check's state per source (domain/data-checks.ts): housekeeping, updated in place. Probe
 * states (ETag, Last-Modified, ArcGIS last edit, content hash) are a JSON object keyed by probe name.
 */
export const sourceChecks = sqliteTable('source_checks', {
  sourceKey: text('source_key').primaryKey(),
  probesJson: text('probes_json').notNull().default('{}'),
  /** ISO timestamps. */
  checkedAt: text('checked_at').notNull(),
  changedAt: text('changed_at'),
  lastOkAt: text('last_ok_at'),
  failures: integer('failures').notNull().default(0),
  lastError: text('last_error'),
  note: text('note'),
  nextCheckAt: text('next_check_at').notNull(),
});

/** Staff-kept spellings: how a source names a place → our public land or hunt location name. */
export const placeAliases = sqliteTable('place_aliases', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  /** `areaKey` of the source's spelling (upper case, collapsed spaces). */
  sourceKey: text('source_key').notNull().unique(),
  /** The spelling as staff typed or the source gave it, for display. */
  sourceName: text('source_name').notNull(),
  publicLandId: integer('public_land_id').references(() => publicLands.id, { onDelete: 'cascade' }),
  locationName: text('location_name'),
  /** True: not one of our places (a private tract, a closed WMA); stop reporting it. */
  ignore: integer('ignore', { mode: 'boolean' }).notNull().default(false),
  version: integer('version').notNull().default(1),
});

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

/**
 * A county under a county-wide rule (`kind`: today "cwd", Georgia DNR's CWD Management Area).
 * Seeded from `seed/county-notices.json`; see domain/notices.ts.
 */
export const countyNotices = sqliteTable(
  'county_notices',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    kind: text('kind').notNull(),
    // No cascade: a county under a notice can't be deleted, only merged.
    countyId: integer('county_id')
      .notNull()
      .references(() => counties.id),
    /** ISO date DNR announced the county's inclusion; null when not known. */
    since: text('since'),
    sourceUrl: text('source_url').notNull(),
  },
  (t) => [
    uniqueIndex('county_notices_kind_county_idx').on(t.kind, t.countyId),
    index('county_notices_county_idx').on(t.countyId),
  ],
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

/**
 * A user's own marks on hunts ("interested", "going", or "ignored"; one per hunt). Personal data, not audited.
 * Keyed by hunt id, which re-imports keep; a re-import that merges hunts moves marks first
 * (`absorbHunts`). Deleting the user or the hunt deletes the mark.
 */
export const huntMarks = sqliteTable(
  'hunt_marks',
  {
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    huntId: integer('hunt_id')
      .notNull()
      .references(() => hunts.id, { onDelete: 'cascade' }),
    status: text('status', { enum: ['interested', 'going', 'ignored'] }).notNull(),
    /** ISO timestamp. */
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.huntId] }), index('hunt_marks_hunt_idx').on(t.huntId)],
);

/**
 * The days a mark covers, one row per range (merged, inside the hunt's dates when written); a mark without rows
 * covers the whole hunt. Read through `fitDays`: ranges a later date change put outside the hunt are left out.
 * Deleting the mark deletes them.
 */
export const huntMarkDays = sqliteTable(
  'hunt_mark_days',
  {
    userId: text('user_id').notNull(),
    huntId: integer('hunt_id').notNull(),
    fromDate: text('from_date').notNull(),
    toDate: text('to_date').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.huntId, t.fromDate] }),
    foreignKey({ columns: [t.userId, t.huntId], foreignColumns: [huntMarks.userId, huntMarks.huntId] }).onDelete(
      'cascade',
    ),
  ],
);

/** Per-user settings kept on the account (one row once the user changes one). */
export const userSettings = sqliteTable(
  'user_settings',
  {
    userId: text('user_id')
      .primaryKey()
      .references(() => user.id, { onDelete: 'cascade' }),
    /**
     * The "My marks" choice: a JSON array of `MarkView`s ('none' = unmarked hunts), in `MARK_VIEWS`
     * order; null = `DEFAULT_SHOW_MARKS` (everything but Ignored hunts).
     */
    showMarks: text('show_marks'),
    /** E.164, unverified: only for exact-match friend search, so not unique. */
    phone: text('phone'),
    /** Others may find this user by part of their name. */
    findableByName: integer('findable_by_name', { mode: 'boolean' }).notNull().default(false),
    /** Friends see this user's marks. */
    shareMarks: integer('share_marks', { mode: 'boolean' }).notNull().default(true),
    /** Email about friend requests and hunt invites. */
    emailNotices: integer('email_notices', { mode: 'boolean' }).notNull().default(true),
    /** Remember the user's last search (`saved_searches`); off also forgets it. */
    rememberSearch: integer('remember_search', { mode: 'boolean' }).notNull().default(true),
  },
  (t) => [index('user_settings_phone_idx').on(t.phone)],
);

/**
 * The last search a user made on a page, as that page's URL search params (JSON, `SavedSearchSchema`).
 * Personal, not audited; deleting the user deletes the rows.
 */
export const savedSearches = sqliteTable(
  'saved_searches',
  {
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    /** Which page (`SAVED_SEARCH_PAGES`): only 'search' for now. */
    page: text('page', { enum: ['search'] }).notNull(),
    /** JSON object of the page's URL search params. */
    search: text('search').notNull(),
    /** ISO timestamp. */
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.page] })],
);

/**
 * The days a user can hunt (the calendar's Availability tab): one row per run of days, merged
 * (`domain/free-days.ts`), never before today. Personal, not audited, shared with no one; deleting
 * the user deletes the rows.
 */
export const freeDays = sqliteTable(
  'free_days',
  {
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    /** ISO date, inclusive. */
    fromDate: text('from_date').notNull(),
    /** ISO date, inclusive. */
    toDate: text('to_date').notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.fromDate] })],
);

/**
 * One row per pair of users (`user_a` < `user_b`): a pending request (from `requested_by`), a
 * friendship, or a declined request kept for the cool-down. Personal data, not audited; deleting
 * either user deletes the row.
 */
export const friendships = sqliteTable(
  'friendships',
  {
    userA: text('user_a')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    userB: text('user_b')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    requestedBy: text('requested_by').notNull(),
    status: text('status', { enum: ['pending', 'accepted', 'declined'] }).notNull(),
    /** ISO timestamps. */
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.userA, t.userB] }),
    index('friendships_user_b_idx').on(t.userB),
    index('friendships_requested_status_idx').on(t.requestedBy, t.status),
  ],
);

/**
 * A user going on a hunt invites a friend to it, for some or all of their days (`hunt_invite_days`; none: the
 * whole hunt). At most one pending invite per hunt, sender and recipient. Personal data, not audited;
 * deleting the hunt or either user deletes it, and `absorbHunts` moves it.
 */
export const huntInvites = sqliteTable(
  'hunt_invites',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    huntId: integer('hunt_id')
      .notNull()
      .references(() => hunts.id, { onDelete: 'cascade' }),
    fromUserId: text('from_user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    toUserId: text('to_user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    note: text('note').notNull().default(''),
    status: text('status', { enum: ['pending', 'accepted', 'declined'] }).notNull(),
    /** ISO timestamps. */
    createdAt: text('created_at').notNull(),
    respondedAt: text('responded_at'),
  },
  (t) => [
    uniqueIndex('hunt_invites_pending_idx')
      .on(t.huntId, t.fromUserId, t.toUserId)
      .where(sql`${t.status} = 'pending'`),
    index('hunt_invites_to_idx').on(t.toUserId, t.status),
    index('hunt_invites_from_idx').on(t.fromUserId),
  ],
);

/** The days an invite covers, one row per range (as `hunt_mark_days`); deleting the invite deletes them. */
export const huntInviteDays = sqliteTable(
  'hunt_invite_days',
  {
    inviteId: integer('invite_id')
      .notNull()
      .references(() => huntInvites.id, { onDelete: 'cascade' }),
    fromDate: text('from_date').notNull(),
    toDate: text('to_date').notNull(),
  },
  (t) => [primaryKey({ columns: [t.inviteId, t.fromDate] })],
);

// ----- trips (domain/trips.ts) ------------------------------------------------

/**
 * A trip: dates, a name, and its people and plans in the tables below. Personal data, never audited. Every
 * write to a trip adds one to `rev` in the same transaction and stamps what it changed with it: `plan_rev` for
 * any change to people or plans, `info_rev` for the name and dates. Deleting the trip deletes everything of it.
 */
export const trips = sqliteTable(
  'trips',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    /** The maker (`trip_members.role = 'maker'`); passes on when they leave (`handOver`). */
    ownerId: text('owner_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    fromDate: text('from_date').notNull(),
    toDate: text('to_date').notNull(),
    /** When every member was home safe (stage 2); null until then. */
    endedAt: text('ended_at'),
    rev: integer('rev').notNull().default(1),
    planRev: integer('plan_rev').notNull().default(1),
    infoRev: integer('info_rev').notNull().default(1),
    /** ISO timestamp. */
    createdAt: text('created_at').notNull(),
  },
  (t) => [index('trips_owner_idx').on(t.ownerId, t.toDate)],
);

/** One row per person asked onto a trip: their role, answer, own dates and where they stay. */
export const tripMembers = sqliteTable(
  'trip_members',
  {
    tripId: integer('trip_id')
      .notNull()
      .references(() => trips.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    role: text('role', { enum: ['maker', 'editor', 'member'] }).notNull(),
    status: text('status', { enum: ['invited', 'going', 'declined', 'left'] }).notNull(),
    /** Who asked them (a user id; null for the maker, or once that person's account is gone). */
    invitedBy: text('invited_by'),
    note: text('note').notNull().default(''),
    /** Own dates; null = the trip's. */
    fromDate: text('from_date'),
    toDate: text('to_date'),
    stay: text('stay', { enum: ['camp', 'own', 'none'] })
      .notNull()
      .default('camp'),
    /** ISO timestamps. */
    invitedAt: text('invited_at').notNull(),
    joinedAt: text('joined_at'),
  },
  (t) => [primaryKey({ columns: [t.tripId, t.userId] }), index('trip_members_user_idx').on(t.userId, t.status)],
);

/**
 * One row per plan: a hunt from the site (`hunt_id`, no spot) or a pin (a spot, no `hunt_id`). For everyone,
 * some of the trip (`trip_item_people`) or one person. A hunt's days are never copied: they are each person's
 * mark on it, inside their own dates. Deleting the hunt deletes its plan; `absorbHunts` moves it.
 */
export const tripItems = sqliteTable(
  'trip_items',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    tripId: integer('trip_id')
      .notNull()
      .references(() => trips.id, { onDelete: 'cascade' }),
    addedBy: text('added_by')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    audience: text('audience', { enum: ['everyone', 'some', 'one'] }).notNull(),
    /** 'hunt', or a pin kind (`TRIP_PIN_KINDS`). */
    kind: text('kind').notNull(),
    huntId: integer('hunt_id').references(() => hunts.id, { onDelete: 'cascade' }),
    lat: real('lat'),
    lon: real('lon'),
    /** A general area's radius in metres; null for an exact spot. */
    radiusM: integer('radius_m'),
    name: text('name').notNull().default(''),
    note: text('note').notNull().default(''),
    /** The area the plan is in: a hunt's land, or the land under a pin when it was saved. */
    publicLandId: integer('public_land_id').references(() => publicLands.id, { onDelete: 'set null' }),
    /** The Georgia county under a pin (null outside Georgia). */
    county: text('county'),
    /** For some and one: who may see it (`TRIP_SEEN_BY`). */
    seenBy: text('seen_by', { enum: ['trip', 'followers', 'me'] })
      .notNull()
      .default('trip'),
    /** The trip's `rev` when this plan last changed. */
    rev: integer('rev').notNull(),
    /** ISO timestamp. */
    createdAt: text('created_at').notNull(),
  },
  (t) => [
    index('trip_items_trip_idx').on(t.tripId),
    uniqueIndex('trip_items_hunt_idx')
      .on(t.tripId, t.huntId)
      .where(sql`${t.huntId} IS NOT NULL`),
    index('trip_items_hunt_id_idx').on(t.huntId),
    check(
      'trip_items_hunt_or_spot',
      sql`(${t.kind} = 'hunt' AND ${t.huntId} IS NOT NULL AND ${t.lat} IS NULL AND ${t.lon} IS NULL) OR (${t.kind} <> 'hunt' AND ${t.huntId} IS NULL AND ${t.lat} IS NOT NULL AND ${t.lon} IS NOT NULL)`,
    ),
  ],
);

/**
 * Who is on a plan for some or one (`on` true). On a plan for everyone, a member's answer: `on` false took
 * themselves off; on a hunt, `on` true said they are in.
 */
export const tripItemPeople = sqliteTable(
  'trip_item_people',
  {
    itemId: integer('item_id')
      .notNull()
      .references(() => tripItems.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    on: integer('on', { mode: 'boolean' }).notNull().default(true),
    /** ISO timestamp: the order people were put on it (a plan passes to the next one). */
    addedAt: text('added_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.itemId, t.userId] }), index('trip_item_people_user_idx').on(t.userId)],
);

/** A pin's days, one row per range (merged with `normalizeDays`, as marks are); none = all of them. */
export const tripItemDays = sqliteTable(
  'trip_item_days',
  {
    itemId: integer('item_id')
      .notNull()
      .references(() => tripItems.id, { onDelete: 'cascade' }),
    fromDate: text('from_date').notNull(),
    toDate: text('to_date').notNull(),
  },
  (t) => [primaryKey({ columns: [t.itemId, t.fromDate] })],
);

/**
 * One counted request for a limit whose window is an hour or more, so the count survives a
 * restart or a deploy. `key` names the limit and who is counted; rows leave as their window passes.
 */
export const limitHits = sqliteTable(
  'limit_hits',
  {
    key: text('key').notNull(),
    /** Epoch milliseconds. */
    at: integer('at').notNull(),
  },
  (t) => [index('limit_hits_key_at_idx').on(t.key, t.at), index('limit_hits_at_idx').on(t.at)],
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

/**
 * One row whose random token changes with every write to a table the public pages read (the triggers of
 * `0043_data_version.sql`; the tables are listed in `data-version.ts`). Random, not a counter, so a restored older
 * database counts as a change too.
 */
export const dataVersion = sqliteTable('data_version', {
  id: integer('id').primaryKey(),
  token: text('token').notNull(),
});

export * from './auth-schema.js';
