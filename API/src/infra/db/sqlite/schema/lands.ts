/**
 * SQLite tables for lookups, public lands, geometry, outlines, zone maps, rut, notices,
 * DNR amenities, land changes, ecoregions, feral hog marks, Corps projects, and place aliases.
 */
import { index, integer, primaryKey, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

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
