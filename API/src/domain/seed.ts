import type { AntlersSeed, DeerRegistrySeed } from './antlers.js';
import type { BookletSeed } from './booklet.js';
import type { CorpsLandsSeed } from './corps.js';
import type { CorpsAreasSeed } from './corps-areas.js';
import type { HarvestSourceRow } from './harvest.js';
import type { BearHarvestSeed, TurkeySpring } from './county-harvest.js';
import type { MultiPolygon, Polygon } from 'geojson';
import type { LandAreasSeed } from './land-areas.js';
import type { LandChangesSeed } from './land-changes.js';
import type { LandOutlinesSeed } from './land-outlines.js';
import type { PublicLandsSeed } from './public-lands-seed.js';
import type { LandEcoregion, MastSeed } from './mast.js';
import type { CountyNoticeSeed } from './notices.js';
import type { RutSeed } from './rut.js';
import type { WmaInfoSeed } from './wma-info.js';
import type { ZoneMapSeed } from './zone-map.js';
import type { HogMarkSeed, SeasonImport } from './stores.js';

/**
 * Committed seed data: one verified hunt year per entry, stored in the same shape a booklet
 * import produces, so a fresh database can be filled without the PDFs or an LLM key.
 * Implemented by `infra/data/seed-files.ts` (JSON files in `API/seed/`).
 */
export interface SeedFiles {
  /** Hunt years available, ascending. */
  seasons(): Promise<number[]>;
  read(seasonStartYear: number): Promise<SeasonImport>;
  /** A hunt year's file SHA-256, of its text with "\n" line endings (a checkout's line endings don't count). */
  sha256(seasonStartYear: number): Promise<string>;
  /** Writes (or replaces) a hunt year; returns where it was written. */
  write(season: SeasonImport): Promise<string>;
}

/**
 * Committed zone maps (`<layer>-YYYY.json`, e.g. `deer-zones-2026.json`): which county is in
 * which zone, per hunt year and layer. Implemented by `infra/data/zone-map-files.ts`.
 */
export interface ZoneMapSeedFiles {
  /** A layer's zone maps by hunt year. */
  read(layer: string): Promise<Map<number, ZoneMapSeed>>;
  /** Writes (or replaces) a hunt year's zone map of one layer; returns where it was written. */
  write(layer: string, seed: ZoneMapSeed): Promise<string>;
}

/** One season's raw harvest summaries, as fetched from the source. */
export interface HarvestSeed {
  readonly seasonStartYear: number;
  /** Where the rows came from. */
  readonly source: string;
  /** ISO timestamp of the fetch. */
  readonly fetchedAt: string;
  readonly rows: readonly HarvestSourceRow[];
}

/**
 * Committed harvest summaries (`harvest-YYYY.json`): the source's rows per season, replayed through
 * the importer at start-up. Implemented by `infra/data/harvest-seed-files.ts`.
 */
export interface HarvestSeedFiles {
  /** Seasons available, ascending. */
  seasons(): Promise<number[]>;
  read(seasonStartYear: number): Promise<HarvestSeed>;
  /** Writes (or replaces) a season; returns where it was written. */
  write(seed: HarvestSeed): Promise<string>;
  /** The file's name and text, exactly as `write` would write it (the admin area's seed download). */
  text(seed: HarvestSeed): { readonly name: string; readonly text: string };
}

/**
 * The committed rut map (`rut-ga.json`): each county's peak rut week. Implemented by
 * `infra/data/rut-files.ts`.
 */
export interface RutSeedFiles {
  /** The committed map, or null when there is none. */
  read(): Promise<RutSeed | null>;
  /** Writes (or replaces) the map; returns where it was written. */
  write(seed: RutSeed): Promise<string>;
  /** The file's name and text as committed (a load's seed file download). */
  text(seed: RutSeed): { readonly name: string; readonly text: string };
}

/**
 * The committed trophy list (`antlers-ga.json`): each area's best buck and each county's record.
 * Implemented by `infra/data/antler-files.ts`.
 */
export interface AntlersSeedFiles {
  read(): Promise<AntlersSeed | null>;
  write(seed: AntlersSeed): Promise<string>;
  text(seed: AntlersSeed): { readonly name: string; readonly text: string };
}

/**
 * The committed Georgia Deer Registry rows (`deer-registry.json`), without hunters' names.
 * Implemented by `infra/data/antler-files.ts`.
 */
export interface DeerRegistrySeedFiles {
  read(): Promise<DeerRegistrySeed | null>;
  write(seed: DeerRegistrySeed): Promise<string>;
  text(seed: DeerRegistrySeed): { readonly name: string; readonly text: string };
}

/**
 * The committed county notices (`county-notices.json`). Implemented by
 * `infra/data/notice-files.ts`.
 */
/** The committed Corps of Engineers projects (`corps-lands.json`). Implemented by `infra/data/corps-files.ts`. */
export interface CorpsLandsSeedFiles {
  /** The committed projects, or null when there are none. */
  read(): Promise<CorpsLandsSeed | null>;
  /** The file's name and text for these projects, formatted as committed. */
  text(seed: CorpsLandsSeed): { readonly name: string; readonly text: string };
}

/**
 * The Corps projects' hunting areas read off their maps (`corps-hunting-areas.geojson`), an input of the
 * land outline build. Implemented by `infra/data/corps-area-files.ts`.
 */
export interface CorpsAreasSeedFiles {
  /** The committed areas, or null when there are none. */
  read(): Promise<CorpsAreasSeed | null>;
}

export interface CountyNoticeSeedFiles {
  /** The committed notices, or null when there are none. */
  read(): Promise<CountyNoticeSeed | null>;
  /** The file's name and text for these notices, formatted as committed. */
  text(seed: CountyNoticeSeed): { readonly name: string; readonly text: string };
}

/**
 * The committed bear harvest summaries (`bear-harvest-ga.json`). Implemented by
 * `infra/data/bear-harvest-files.ts`.
 */
export interface BearHarvestSeedFiles {
  /** The committed summaries, or null when there are none. */
  read(): Promise<BearHarvestSeed | null>;
  /** The file to commit for a seed (as transcribed: newest season first, one row per line). */
  text(seed: BearHarvestSeed): { readonly name: string; readonly text: string };
}

/**
 * The committed DNR property info (`wma-info.json`, written by `npm run import-wma-info`).
 * Implemented by `infra/data/wma-info-files.ts`.
 */
export interface WmaInfoSeedFiles {
  /** The committed file, or null when there is none. */
  read(): Promise<WmaInfoSeed | null>;
  /** Writes the file; returns its path. */
  write(seed: WmaInfoSeed): Promise<string>;
  /** The file's name and text as committed (a load's seed file download). */
  text(seed: WmaInfoSeed): { readonly name: string; readonly text: string };
}

/**
 * The committed land outlines (`land-shapes.geojson`, written by `npm run import-land-shapes`).
 */
export interface LandShapesSeedFiles {
  /** The committed file with its SHA-256 (of the bytes read), or null when there is none. */
  read(): Promise<{ readonly seed: LandOutlinesSeed; readonly sha256: string } | null>;
  /** Writes the file, one feature per line; returns its path. */
  write(seed: LandOutlinesSeed): Promise<string>;
  /** The file's name and text as committed (a load's seed file download). */
  text(seed: LandOutlinesSeed): { readonly name: string; readonly text: string };
}

/** The committed booklet excerpts, one hunt year per file (`booklet-YYYY.json`). */
export interface BookletSeedFiles {
  /** Hunt years with a file, oldest first. */
  seasons(): Promise<number[]>;
  /** One year's file with its SHA-256 (of the bytes read), or null when there is none. */
  read(seasonStartYear: number): Promise<{ readonly seed: BookletSeed; readonly sha256: string } | null>;
  /** Writes the file, one excerpt and one link per line; returns its path. */
  write(seed: BookletSeed): Promise<string>;
}

/** The committed designated areas (`land-areas.geojson`, written with the land outlines). */
export interface LandAreasSeedFiles {
  /** The committed file with its SHA-256 (of the bytes read), or null when there is none. */
  read(): Promise<{ readonly seed: LandAreasSeed; readonly sha256: string } | null>;
  /** Writes the file, one feature per line; returns its path. */
  write(seed: LandAreasSeed): Promise<string>;
  /** The file's name and text as committed (a load's seed file download). */
  text(seed: LandAreasSeed): { readonly name: string; readonly text: string };
}

/** The committed list of public lands (`public-lands.json`, written by `npm run import-lands`). */
export interface PublicLandsSeedFiles {
  /** The committed file with its SHA-256 (of the bytes read), or null when there is none. */
  read(): Promise<{ readonly seed: PublicLandsSeed; readonly sha256: string } | null>;
  /** Writes the file, one land per line; returns its path. */
  write(seed: PublicLandsSeed): Promise<string>;
}

/**
 * The committed acorn surveys (`mast-ga.json`, transcribed by hand from DNR's yearly PDF).
 * Implemented by `infra/data/mast-files.ts`.
 */
export interface MastSeedFiles {
  /** The committed surveys, or null when there are none. */
  read(): Promise<MastSeed | null>;
  /** EPA's ecoregion outlines (`ga-ecoregions.geojson`), or null when there are none. */
  ecoregions(): Promise<EcoregionShapes | null>;
  /** The file to commit for a seed (as transcribed: one row per line). */
  text(seed: MastSeed): { readonly name: string; readonly text: string };
}

/** Ecoregion outlines, each with its Level III and Level IV codes. */
export interface EcoregionShapes {
  readonly features: readonly {
    readonly properties: LandEcoregion;
    readonly geometry: Polygon | MultiPolygon;
  }[];
}

/**
 * Committed turkey springs (`turkey-spring-YYYY.json`, written by `npm run import-turkey`).
 * Implemented by `infra/data/turkey-files.ts`.
 */
export interface TurkeySeedFiles {
  /** Springs with a file, oldest first. */
  springs(): Promise<number[]>;
  read(spring: number): Promise<TurkeySpring>;
  /** Writes the spring's file; returns its path. */
  write(spring: TurkeySpring): Promise<string>;
  /** The spring's file name and text, as committed (`seed/turkey-spring-YYYY.json`). */
  text(spring: TurkeySpring): { readonly name: string; readonly text: string };
}

/**
 * Staff's feral hog marks (`feral-hogs.json`, written by `npm run db:seed -- --export`). Start-up
 * stores them when the database has no marks. Implemented by `infra/data/feral-hog-files.ts`.
 */
/** `seed/land-changes.json`: staff's flags and removals (domain/land-changes.ts). */
export interface LandChangeSeedFiles {
  /** The committed file, or null when there is none. */
  read(): Promise<LandChangesSeed | null>;
  /** Writes the file, one flag per line; returns its path. */
  write(seed: LandChangesSeed): Promise<string>;
}

export interface FeralHogSeedFiles {
  /** The committed marks, or null when there is no file. */
  read(): Promise<HogMarkSeed[] | null>;
  /** Writes the file, one mark per line; returns its path. */
  write(marks: readonly HogMarkSeed[]): Promise<string>;
}
