import { and, asc, count, eq, inArray } from 'drizzle-orm';
import type { BookletPageSet } from '../../../domain/booklet-pages.js';
import {
  BookletExcerptSchema,
  identityKey,
  type BookletExcerpt,
  type BookletExtraction,
  type BookletLink,
  type HuntIdentity,
  type StoredExcerpt,
} from '../../../domain/booklet.js';
import { HuntRecordSchema, type LocationType } from '../../../domain/hunt.js';
import type {
  BookletCoverageRow,
  BookletSource,
  BookletStore,
  HuntExcerptLink,
  StoredBookletExcerpt,
} from '../../../domain/stores.js';
import type { SqliteDb } from './client.js';
import { chunks, IN_CHUNK, settle } from './lookups.js';
import { animals, bookletExcerpts, bookletLinks, bookletPages, bookletSources, hunts, weaponTypes } from './schema.js';

export class SqliteBookletStore implements BookletStore {
  constructor(private readonly db: SqliteDb) {}

  replaceSeason(
    seasonStartYear: number,
    booklet: BookletExtraction,
    source: { readonly file: string; readonly sha256: string },
    seedSha256: string | null,
  ): Promise<{ readonly excerpts: number; readonly links: number }> {
    return settle(() =>
      this.db.transaction((tx) => {
        // Excerpts and links cascade with the source row.
        tx.delete(bookletSources).where(eq(bookletSources.seasonStartYear, seasonStartYear)).run();
        tx.insert(bookletSources)
          .values({
            seasonStartYear,
            file: source.file,
            sha256: source.sha256,
            seedSha256,
            loadedAt: new Date().toISOString(),
          })
          .run();
        const ids = new Map<string, number>();
        for (const excerpt of booklet.excerpts) {
          const row = tx
            .insert(bookletExcerpts)
            .values({
              seasonStartYear,
              key: excerpt.key,
              locationType: excerpt.body.kind === 'listing' ? excerpt.body.location_type : null,
              title: excerptTitle(excerpt.body),
              pageFrom: excerpt.page_from,
              pageTo: excerpt.page_to,
              bodyJson: JSON.stringify(excerpt.body),
            })
            .returning({ id: bookletExcerpts.id })
            .get();
          ids.set(excerpt.key, row.id);
        }
        const rows = booklet.links.flatMap((link) => {
          const excerptId = ids.get(link.excerpt);
          if (excerptId === undefined) return [];
          return [
            {
              seasonStartYear,
              excerptId,
              locationType: link.location_type,
              locationName: link.location_name,
              animal: link.animal,
              weaponType: link.weapon_type,
              startDate: link.start_date,
              endDate: link.end_date,
              linesJson: JSON.stringify(link.lines),
            },
          ];
        });
        for (const part of chunks(rows, IN_CHUNK)) tx.insert(bookletLinks).values(part).run();
        return { excerpts: ids.size, links: rows.length };
      }),
    );
  }

  source(seasonStartYear: number): Promise<BookletSource | null> {
    return settle(() => {
      const row = this.db
        .select({ file: bookletSources.file, sha256: bookletSources.sha256, seedSha256: bookletSources.seedSha256 })
        .from(bookletSources)
        .where(eq(bookletSources.seasonStartYear, seasonStartYear))
        .get();
      return row ?? null;
    });
  }

  huntLinks(huntIds: readonly number[]): Promise<Map<number, HuntExcerptLink>> {
    return settle(() => huntLinksTx(this.db, huntIds));
  }

  excerpts(ids: readonly number[]): Promise<Map<number, StoredBookletExcerpt>> {
    return settle(() => excerptsTx(this.db, ids));
  }

  landExcerpts(landId: number, seasonStartYear: number): Promise<StoredBookletExcerpt[]> {
    return settle(() => {
      const ids = this.db
        .select({ id: hunts.id })
        .from(hunts)
        .where(and(eq(hunts.publicLandId, landId), eq(hunts.seasonStartYear, seasonStartYear)))
        .all()
        .map((r) => r.id);
      const links = huntLinksTx(this.db, ids);
      const excerpts = excerptsTx(this.db, [...new Set([...links.values()].map((l) => l.excerptId))]);
      return [...excerpts.values()].sort((a, b) => a.pageFrom - b.pageFrom || a.key.localeCompare(b.key));
    });
  }

  coverage(seasonStartYear: number): Promise<BookletCoverageRow[]> {
    return settle(() => {
      const rows = this.db
        .select({ id: hunts.id, locationType: hunts.locationType, origin: hunts.origin })
        .from(hunts)
        .where(eq(hunts.seasonStartYear, seasonStartYear))
        .all();
      const links = huntLinksTx(
        this.db,
        rows.map((r) => r.id),
      );
      const counts = new Map<string, { locationType: string; origin: string; hunts: number; linked: number }>();
      for (const row of rows) {
        const key = `${row.locationType}|${row.origin}`;
        const count = counts.get(key) ?? { locationType: row.locationType, origin: row.origin, hunts: 0, linked: 0 };
        count.hunts++;
        if (links.has(row.id)) count.linked++;
        counts.set(key, count);
      }
      return [...counts.values()].sort(
        (a, b) => a.locationType.localeCompare(b.locationType) || a.origin.localeCompare(b.origin),
      );
    });
  }

  pages(seasonStartYear: number): Promise<BookletPageSet | null> {
    return settle(() => {
      const rows = this.db
        .select()
        .from(bookletPages)
        .where(eq(bookletPages.seasonStartYear, seasonStartYear))
        .orderBy(asc(bookletPages.page))
        .all();
      const first = rows[0];
      if (!first) return null;
      return {
        seasonStartYear,
        sha256: first.sha256,
        pages: rows.map((r) => ({ page: r.page, width: r.width, height: r.height, bytes: r.bytes })),
      };
    });
  }

  pageCounts(): Promise<Map<number, number>> {
    return settle(
      () =>
        new Map(
          this.db
            .select({ season: bookletPages.seasonStartYear, pages: count() })
            .from(bookletPages)
            .groupBy(bookletPages.seasonStartYear)
            .all()
            .map((r) => [r.season, r.pages]),
        ),
    );
  }

  replacePages(set: BookletPageSet): Promise<void> {
    return settle(() => {
      this.db.transaction((tx) => {
        tx.delete(bookletPages).where(eq(bookletPages.seasonStartYear, set.seasonStartYear)).run();
        for (const part of chunks(set.pages, 200)) {
          tx.insert(bookletPages)
            .values(part.map((p) => ({ seasonStartYear: set.seasonStartYear, sha256: set.sha256, ...p })))
            .run();
        }
      });
    });
  }

  exportSeason(seasonStartYear: number): Promise<BookletExtraction | null> {
    return settle(() => {
      if (!this.db.select().from(bookletSources).where(eq(bookletSources.seasonStartYear, seasonStartYear)).get()) {
        return null;
      }
      const stored = this.db
        .select()
        .from(bookletExcerpts)
        .where(eq(bookletExcerpts.seasonStartYear, seasonStartYear))
        // In the order they were stored, so an export writes the file `extract-booklet` does.
        .orderBy(asc(bookletExcerpts.id))
        .all();
      const keys = new Map(stored.map((e) => [e.id, e.key]));
      const excerpts: StoredExcerpt[] = stored.map((e) => ({
        key: e.key,
        page_from: e.pageFrom,
        page_to: e.pageTo,
        body: parseBody(e.bodyJson),
      }));
      const links: BookletLink[] = this.db
        .select()
        .from(bookletLinks)
        .where(eq(bookletLinks.seasonStartYear, seasonStartYear))
        .orderBy(asc(bookletLinks.id))
        .all()
        .map((l) => ({
          location_type: l.locationType as LocationType,
          location_name: l.locationName,
          animal: l.animal,
          weapon_type: l.weaponType,
          start_date: l.startDate,
          end_date: l.endDate,
          excerpt: keys.get(l.excerptId) ?? '',
          lines: parseLines(l.linesJson),
        }));
      return { excerpts, links };
    });
  }
}

/** A short name for the excerpt row: the listing's area, or the table's title. */
function excerptTitle(body: BookletExcerpt): string {
  return body.kind === 'listing' ? body.name : (body.title ?? body.headings.join(' · '));
}

function parseBody(json: string): BookletExcerpt {
  return BookletExcerptSchema.parse(JSON.parse(json));
}

function parseLines(json: string): number[] {
  const value: unknown = JSON.parse(json);
  return Array.isArray(value) ? value.filter((n): n is number => typeof n === 'number') : [];
}

/** A staff row's booklet identity, from the values it was edited from (null when staff added it). */
function editedFrom(json: string | null): HuntIdentity | null {
  if (!json) return null;
  const parsed = HuntRecordSchema.safeParse(JSON.parse(json));
  if (!parsed.success) return null;
  const r = parsed.data;
  return {
    location_type: r.location_type,
    location_name: r.location_name,
    animal: r.animal,
    weapon_type: r.weapon_type,
    start_date: r.start_date,
    end_date: r.end_date,
  };
}

function huntLinksTx(db: SqliteDb, huntIds: readonly number[]): Map<number, HuntExcerptLink> {
  const out = new Map<number, HuntExcerptLink>();
  const wanted: { id: number; season: number; identity: HuntIdentity; staffEdited: boolean }[] = [];
  for (const part of chunks([...new Set(huntIds)], IN_CHUNK)) {
    const rows = db
      .select({
        id: hunts.id,
        season: hunts.seasonStartYear,
        origin: hunts.origin,
        locationType: hunts.locationType,
        locationName: hunts.locationName,
        animal: animals.name,
        weaponType: weaponTypes.name,
        startDate: hunts.startDate,
        endDate: hunts.endDate,
        importedJson: hunts.importedJson,
      })
      .from(hunts)
      .innerJoin(animals, eq(animals.id, hunts.animalId))
      .innerJoin(weaponTypes, eq(weaponTypes.id, hunts.weaponTypeId))
      .where(inArray(hunts.id, part))
      .all();
    for (const row of rows) {
      if (row.origin === 'import') {
        wanted.push({
          id: row.id,
          season: row.season,
          staffEdited: false,
          identity: {
            location_type: row.locationType as LocationType,
            location_name: row.locationName,
            animal: row.animal,
            weapon_type: row.weaponType,
            start_date: row.startDate,
            end_date: row.endDate,
          },
        });
      } else if (row.origin === 'manual') {
        const identity = editedFrom(row.importedJson);
        if (identity) wanted.push({ id: row.id, season: row.season, identity, staffEdited: true });
      }
    }
  }
  if (wanted.length === 0) return out;

  // One query per hunt year, by the location names asked for; matched on the whole identity in TS.
  const bySeason = new Map<number, Set<string>>();
  for (const w of wanted) bySeason.set(w.season, (bySeason.get(w.season) ?? new Set()).add(w.identity.location_name));
  const links = new Map<string, { excerptId: number; lines: number[] }>();
  for (const [season, names] of bySeason) {
    for (const part of chunks([...names], IN_CHUNK)) {
      const rows = db
        .select()
        .from(bookletLinks)
        .where(and(eq(bookletLinks.seasonStartYear, season), inArray(bookletLinks.locationName, part)))
        .orderBy(asc(bookletLinks.id))
        .all();
      for (const row of rows) {
        const key = `${String(season)}|${identityKey({
          location_type: row.locationType as LocationType,
          location_name: row.locationName,
          animal: row.animal,
          weapon_type: row.weaponType,
          start_date: row.startDate,
          end_date: row.endDate,
        })}`;
        if (!links.has(key)) links.set(key, { excerptId: row.excerptId, lines: parseLines(row.linesJson) });
      }
    }
  }
  for (const w of wanted) {
    const link = links.get(`${String(w.season)}|${identityKey(w.identity)}`);
    if (link) out.set(w.id, { ...link, staffEdited: w.staffEdited });
  }
  return out;
}

function excerptsTx(db: SqliteDb, ids: readonly number[]): Map<number, StoredBookletExcerpt> {
  const out = new Map<number, StoredBookletExcerpt>();
  for (const part of chunks([...new Set(ids)], IN_CHUNK)) {
    for (const row of db.select().from(bookletExcerpts).where(inArray(bookletExcerpts.id, part)).all()) {
      out.set(row.id, {
        id: row.id,
        seasonStartYear: row.seasonStartYear,
        key: row.key,
        pageFrom: row.pageFrom,
        pageTo: row.pageTo,
        body: parseBody(row.bodyJson),
      });
    }
  }
  return out;
}
