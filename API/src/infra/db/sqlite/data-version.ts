import type Database from 'better-sqlite3';

/**
 * Tables the public pages read. Each has three triggers (`0043_data_version.sql`) that replace the token in
 * `data_version` on every insert, update and delete, which clears the server's cache (`http/response-cache.ts`)
 * and tells browsers that their copy is old. A new table goes in this list, with triggers in its migration, or in
 * `PRIVATE_TABLES`; `test/infra/db/data-version.test.ts` fails until it does. When unsure, choose this one: an
 * extra change of the token costs a little work, a missing one shows old data.
 */
export const PUBLIC_TABLES = [
  'animals',
  'booklet_excerpts',
  'booklet_links',
  'booklet_sources',
  'corps_projects',
  'counties',
  'county_antlers',
  'county_areas',
  'county_harvest',
  'county_notices',
  'county_regions',
  'county_rut',
  'deer_registry',
  'harvest_sources',
  'harvest_stat_hunts',
  'harvest_stats',
  'hunt_counties',
  'hunt_harvest_history',
  'hunt_hog_sources',
  'hunt_specifications',
  'hunts',
  'imports',
  'land_antlers',
  'land_ecoregions',
  'land_feral_hogs',
  'land_harvest',
  'mast_ratings',
  'mast_route_lands',
  'public_land_amenities',
  'public_land_animals',
  'public_land_antlers',
  'public_land_areas',
  'public_land_changes',
  'public_land_counties',
  'public_land_dnr_info',
  'public_land_geometries',
  'public_land_outlines',
  'public_land_zones',
  'public_lands',
  'region_harvest',
  'rut_sources',
  'specifications',
  'turkey_broods',
  'weapon_types',
  'zone_map_counties',
  'zone_map_zones',
  'zone_maps',
  'zones',
] as const;

/**
 * Tables no public answer reads: accounts and what people keep in them, limits (`rate_limit` changes on every
 * sign-in attempt), and staff bookkeeping. Writing to them changes no token.
 */
export const PRIVATE_TABLES = [
  'account',
  'assistant_approval_tokens',
  'assistant_changes',
  'assistant_usage',
  'audit_log',
  'booklet_pages',
  'data_loads',
  'data_version',
  'devices',
  'free_days',
  'friendships',
  'home_shortcuts',
  'hunt_invite_days',
  'hunt_invites',
  'hunt_mark_days',
  'hunt_marks',
  'jobs',
  'jwks',
  'limit_hits',
  'nearby_answers',
  'nearby_ask_reports',
  'nearby_asks',
  'nearby_recipients',
  'oauth_access_token',
  'oauth_client',
  'oauth_client_assertion',
  'oauth_client_resource',
  'oauth_consent',
  'oauth_refresh_token',
  'oauth_resource',
  'outbox',
  'photo_deletes',
  'place_aliases',
  'rate_limit',
  'saved_searches',
  'seed_files',
  'seeded_land_keys',
  'session',
  'source_checks',
  'trip_due',
  'trip_events',
  'trip_followers',
  'trip_item_days',
  'trip_item_people',
  'trip_items',
  'trip_members',
  'trip_message_reports',
  'trip_phone_places',
  'trip_photos',
  'trip_vehicles',
  'trips',
  'two_factor',
  'user',
  'user_settings',
  'verification',
] as const;

/** The events a public table's triggers cover, as in their names (`data_version_hunts_insert`). */
export const TRIGGER_EVENTS = ['insert', 'update', 'delete'] as const;

export const triggerName = (table: string, event: (typeof TRIGGER_EVENTS)[number]): string =>
  `data_version_${table}_${event}`;

/**
 * Reads the public data's token (about a microsecond, so every request can). When another connection changed the
 * public data (a CLI run against the live database, a second app process), `onOutsideChange` runs first: what the
 * stores keep in memory is cleared only by their own writes.
 */
export class DataVersion {
  private readonly token: Database.Statement<[], string>;
  private readonly replace: Database.Statement<[]>;
  private readonly otherWrites: Database.Statement<[], number>;
  /** Both values as of one moment: a commit between two separate reads would be missed for good. */
  private readonly snapshot: () => { readonly token: string; readonly others: number };
  private last: { readonly token: string; readonly others: number };

  constructor(
    sqlite: Database.Database,
    private readonly onOutsideChange: () => void,
  ) {
    this.token = sqlite.prepare<[], string>('SELECT token FROM data_version WHERE id = 1').pluck();
    // As the triggers do.
    this.replace = sqlite.prepare<[]>('UPDATE data_version SET token = lower(hex(randomblob(8)))');
    // Changes only when another connection commits; never for this one's own writes.
    this.otherWrites = sqlite.prepare<[], number>('PRAGMA data_version').pluck();
    this.snapshot = sqlite.transaction(() => {
      const token = this.token.get();
      if (token === undefined) throw new Error('data_version has no row');
      return { token, others: this.otherWrites.get() ?? 0 };
    });
    // Before start-up fills what the stores keep in memory, so no later write goes unnoticed.
    this.last = this.snapshot();
  }

  /** A new token although no data changed (`Stores.renewDataVersion` says when). */
  renew(): void {
    this.replace.run();
  }

  read(): string {
    const now = this.snapshot();
    const outside = now.others !== this.last.others && now.token !== this.last.token;
    this.last = now;
    if (outside) this.onOutsideChange();
    return now.token;
  }
}
