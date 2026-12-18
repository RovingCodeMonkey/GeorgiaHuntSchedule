/**
 * The booklet's own entry for each hunt (`domain/booklet.ts`): stored with every booklet import, loaded at
 * start-up from `seed/booklet-YYYY.json` when that changed, and read with the hunt by its identity.
 */
import {
  BOOKLET_SEED_FORMAT,
  type BookletExcerptDto,
  type BookletExtraction,
  type BookletSeed,
  type HuntBookletDto,
  type LandBookletDto,
} from '../domain/booklet.js';
import type { BookletSeedFiles } from '../domain/seed.js';
import type { StoredBookletExcerpt, Stores } from '../domain/stores.js';
import type { Logger } from '../lib/logger.js';

const toDto = (e: StoredBookletExcerpt): BookletExcerptDto => ({
  key: e.key,
  page_from: e.pageFrom,
  page_to: e.pageTo,
  body: e.body,
});

/** One hunt's listing or table and its lines; null when it has none (staff-added, rule-made, an LLM row). */
export async function huntBooklet(stores: Stores, huntId: number): Promise<HuntBookletDto | null> {
  const link = (await stores.booklet.huntLinks([huntId])).get(huntId);
  if (!link) return null;
  const excerpt = (await stores.booklet.excerpts([link.excerptId])).get(link.excerptId);
  if (!excerpt) return null;
  const source = await stores.booklet.source(excerpt.seasonStartYear);
  return {
    season: excerpt.seasonStartYear,
    file: source?.file ?? '',
    excerpt: toDto(excerpt),
    lines: link.lines,
    staff_edited: link.staffEdited,
  };
}

/** The listings a land's hunts of one year come from, in booklet order. */
export async function landBooklet(stores: Stores, landId: number, season: number): Promise<LandBookletDto> {
  const [source, excerpts] = await Promise.all([
    stores.booklet.source(season),
    stores.booklet.landExcerpts(landId, season),
  ]);
  return { season, file: source?.file ?? null, excerpts: excerpts.map(toDto) };
}

/** The hunts (of those given) that have an excerpt: `HuntDto.has_excerpt`. */
export async function huntsWithExcerpt(stores: Stores, huntIds: readonly number[]): Promise<Set<number>> {
  if (huntIds.length === 0) return new Set();
  return new Set((await stores.booklet.huntLinks(huntIds)).keys());
}

/** Stores one year's excerpts, read from the booklet whose file and SHA-256 are given. */
export async function storeBooklet(
  stores: Stores,
  seasonStartYear: number,
  booklet: BookletExtraction,
  source: { readonly file: string; readonly sha256: string },
  seedSha256: string | null = null,
): Promise<{ readonly excerpts: number; readonly links: number }> {
  return stores.booklet.replaceSeason(seasonStartYear, booklet, source, seedSha256);
}

/** The booklet whose hunts a year holds now: its latest import's (or seed load's) file and hash. */
export async function heldBooklet(
  stores: Stores,
  seasonStartYear: number,
): Promise<{ file: string; sha256: string } | null> {
  const runs = (await stores.hunts.listImports()).filter((r) => r.seasonStartYear === seasonStartYear);
  const latest = runs.reduce<(typeof runs)[number] | null>((a, b) => (a === null || b.id > a.id ? b : a), null);
  return latest ? { file: latest.sourceFile, sha256: latest.fileSha256 } : null;
}

export interface SeedBookletsResult {
  /** Hunt years loaded from their file. */
  readonly loaded: readonly number[];
  /** Hunt years whose file was read from another booklet than the year's hunts (left as they were). */
  readonly refused: readonly number[];
}

/**
 * Loads each committed `booklet-YYYY.json` whose hash differs from the one stored, for hunt years the database
 * holds. A file read from another booklet than the one the year's hunts came from is refused: the excerpts
 * must be that booklet's (a newer import keeps its own).
 */
export async function seedBooklets(
  stores: Stores,
  files: BookletSeedFiles,
  logger: Logger,
): Promise<SeedBookletsResult> {
  const loaded: number[] = [];
  const refused: number[] = [];
  for (const season of await files.seasons()) {
    const file = await files.read(season);
    if (!file) continue;
    const stored = await stores.booklet.source(season);
    if (stored?.seedSha256 === file.sha256) continue;
    const held = await heldBooklet(stores, season);
    if (!held) continue;
    if (held.sha256 !== file.seed.source.sha256) {
      if (stored?.sha256 !== held.sha256) {
        logger.warn('booklet seed is from another booklet than the hunts; not loaded', {
          season,
          seedBooklet: file.seed.source.file,
          huntsBooklet: held.file,
        });
      }
      refused.push(season);
      continue;
    }
    const counts = await storeBooklet(stores, season, file.seed, file.seed.source, file.sha256);
    logger.info('seeded booklet excerpts', { season, ...counts });
    loaded.push(season);
  }
  return { loaded, refused };
}

/** A year's stored excerpts as its seed file; null when the year has none. */
export async function bookletSeedOf(stores: Stores, seasonStartYear: number): Promise<BookletSeed | null> {
  const [source, stored] = await Promise.all([
    stores.booklet.source(seasonStartYear),
    stores.booklet.exportSeason(seasonStartYear),
  ]);
  if (!source || !stored) return null;
  return {
    format: BOOKLET_SEED_FORMAT,
    seasonStartYear,
    source: { file: source.file, sha256: source.sha256 },
    excerpts: [...stored.excerpts],
    links: [...stored.links],
  };
}

/** Writes the stored excerpts of the given hunt years (default: every year held) to their seed files. */
export async function exportBookletSeeds(
  stores: Stores,
  files: BookletSeedFiles,
  years?: readonly number[],
): Promise<string[]> {
  const paths: string[] = [];
  for (const year of years ?? (await stores.hunts.seasons())) {
    const seed = await bookletSeedOf(stores, year);
    if (seed) paths.push(await files.write(seed));
  }
  return paths;
}
