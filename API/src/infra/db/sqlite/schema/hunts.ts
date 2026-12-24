/**
 * SQLite tables for imports, hunts, booklet excerpts/pages, seed hashes, data loads, source checks, and data version.
 */
import { index, integer, primaryKey, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { animals, counties, publicLands, specifications, weaponTypes } from './lands.js';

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

// ----- booklet excerpts (domain/booklet.ts) ----------------------------------

/** The booklet a hunt year's excerpts were read from, and the hash of the last seed file loaded. */
export const bookletSources = sqliteTable('booklet_sources', {
  seasonStartYear: integer('season_start_year').primaryKey(),
  file: text('file').notNull(),
  sha256: text('sha256').notNull(),
  /** The hash of the last `seed/booklet-YYYY.json` loaded, kept through later imports; null when none was. */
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

/**
 * One row whose random token changes with every write to a table the public pages read (the triggers of
 * `0043_data_version.sql`; the tables are listed in `data-version.ts`). Random, not a counter, so a restored older
 * database counts as a change too.
 */
export const dataVersion = sqliteTable('data_version', {
  id: integer('id').primaryKey(),
  token: text('token').notNull(),
});
