/**
 * Rule-made hunt rows (`hunts.origin` `hog-rule`, `corps-rule`): one season's rows replaced, ids kept,
 * as the re-import rule keeps booklet ids (`importSeasonTx`).
 */
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import type { HogRow } from '../../../domain/feral-hogs.js';
import type { HogReplaceSummary, HuntChange, HuntOrigin } from '../../../domain/stores.js';
import { absorbHunts, huntColumns, resolveAllIds, writeAllLinks, type HuntLinks } from './hunt-store.js';
import { chunks, IN_CHUNK, type SqliteTx } from './lookups.js';
import { animals, hunts, imports, weaponTypes } from './schema.js';

const SPEC_SEPARATOR = '; ';
const DAY_MS = 86_400_000;

/** A rule-made row: the hog rule's shape (its source seasons are the hog rule's own links). */
export type RuleRow = HogRow;
export type RuleOrigin = Exclude<HuntOrigin, 'import' | 'manual'>;

/** An old rule-made row a new one may take over. */
interface OldRuleRow {
  readonly id: number;
  readonly locationType: string;
  readonly locationName: string;
  readonly animal: string;
  readonly weaponType: string;
  readonly startDate: string | null;
  readonly endDate: string | null;
  readonly specificationsText: string;
}

function changeOf(row: RuleRow): HuntChange {
  return {
    location_type: row.locationType,
    location_name: row.locationName,
    counties: [...row.counties],
    animal: row.animal,
    weapon_type: row.weaponType,
    start_date: row.startDate,
    end_date: row.endDate,
    specifications: [...row.specifications],
    bag_limit_notes: row.bagLimitNotes,
    source_page: row.sourcePage,
    source_text: row.sourceText,
    publicLandId: row.publicLandId,
  };
}

/** Both undated, or dates overlapping (inclusive). */
function sameRun(row: RuleRow, old: OldRuleRow): boolean {
  if (row.startDate === null || old.startDate === null) return row.startDate === null && old.startDate === null;
  const end = row.endDate ?? row.startDate;
  const oldEnd = old.endDate ?? old.startDate;
  return row.startDate <= oldEnd && end >= old.startDate;
}

function overlap(row: RuleRow, old: OldRuleRow): number {
  if (row.startDate === null || old.startDate === null) return 0;
  const start = Math.max(Date.parse(row.startDate), Date.parse(old.startDate));
  const end = Math.min(Date.parse(row.endDate ?? row.startDate), Date.parse(old.endDate ?? old.startDate));
  return Math.max(0, Math.round((end - start) / DAY_MS) + 1);
}

/**
 * Replaces one season's rule-made rows of an origin (at these lands; every land when null) with new
 * ones, keeping ids: a new row takes the old row at the same place, animal and weapon whose dates overlap (the
 * closest first), overlapping leftovers are absorbed into it (marks and invites move), the rest are
 * deleted. `afterWrite` stores a row's own links (the hog rule's source seasons).
 */
export function replaceRuleHuntsTx(
  tx: SqliteTx,
  origin: RuleOrigin,
  seasonStartYear: number,
  landIds: readonly number[] | null,
  rows: readonly RuleRow[],
  afterWrite?: (huntId: number, row: RuleRow) => void,
): HogReplaceSummary {
  const latest = tx
    .select({ id: imports.id })
    .from(imports)
    .where(eq(imports.seasonStartYear, seasonStartYear))
    .orderBy(desc(imports.id))
    .limit(1)
    .get();
  if (!latest) return { inserted: 0, updated: 0, deleted: 0 };
  const wanted = landIds === null ? null : new Set(landIds);
  const fresh = rows.filter(
    (r) => r.seasonStartYear === seasonStartYear && (wanted === null || wanted.has(r.publicLandId)),
  );

  const landFilter =
    landIds === null ? undefined : landIds.length === 0 ? sql`0` : inArray(hunts.publicLandId, [...landIds]);
  const old: OldRuleRow[] = tx
    .select({
      id: hunts.id,
      locationType: hunts.locationType,
      locationName: hunts.locationName,
      animal: animals.name,
      weaponType: weaponTypes.name,
      startDate: hunts.startDate,
      endDate: hunts.endDate,
      specificationsText: hunts.specificationsText,
    })
    .from(hunts)
    .innerJoin(animals, eq(animals.id, hunts.animalId))
    .innerJoin(weaponTypes, eq(weaponTypes.id, hunts.weaponTypeId))
    .where(and(eq(hunts.seasonStartYear, seasonStartYear), eq(hunts.origin, origin), landFilter))
    .orderBy(asc(hunts.id))
    .all();

  // Each new row's candidates, then the closest pairs first (as the re-import rule assigns).
  const candidates = fresh.map((row) =>
    old.filter(
      (o) =>
        o.locationType === row.locationType &&
        o.locationName === row.locationName &&
        o.animal === row.animal &&
        o.weaponType === row.weaponType &&
        sameRun(row, o),
    ),
  );
  const pairs = candidates.flatMap((list, index) => {
    const row = fresh[index];
    if (!row) return [];
    return list.map((o) => {
      const sameDates = o.startDate === row.startDate && o.endDate === row.endDate;
      const sameTags = o.specificationsText === row.specifications.join(SPEC_SEPARATOR);
      return {
        index,
        id: o.id,
        score: [sameDates && sameTags ? 1 : 0, sameDates ? 1 : 0, sameTags ? 1 : 0, overlap(row, o)],
      };
    });
  });
  pairs.sort((a, b) => {
    for (let i = 0; i < a.score.length; i++) {
      const diff = (b.score[i] ?? 0) - (a.score[i] ?? 0);
      if (diff !== 0) return diff;
    }
    return a.id - b.id || a.index - b.index;
  });
  const assigned = new Map<number, number>();
  const taken = new Set<number>();
  for (const { index, id } of pairs) {
    if (assigned.has(index) || taken.has(id)) continue;
    assigned.set(index, id);
    taken.add(id);
  }

  let inserted = 0;
  let updated = 0;
  let deleted = 0;
  const handled = new Set<number>(taken);
  const idsOf = resolveAllIds(tx, fresh.map(changeOf));
  const links: HuntLinks[] = [];
  for (const [index, row] of fresh.entries()) {
    const change = changeOf(row);
    const ids = idsOf(change);
    const columns = huntColumns(change, ids);
    let id = assigned.get(index);
    if (id === undefined) {
      id = tx
        .insert(hunts)
        .values({ importId: latest.id, seasonStartYear, ...columns, origin })
        .returning({ id: hunts.id })
        .get().id;
      inserted++;
    } else {
      const before = tx.select().from(hunts).where(eq(hunts.id, id)).get();
      const changed =
        before === undefined ||
        (Object.keys(columns) as (keyof typeof columns)[]).some((k) => before[k] !== columns[k]);
      tx.update(hunts)
        .set({ importId: latest.id, ...columns, ...(changed && before ? { version: before.version + 1 } : {}) })
        .where(eq(hunts.id, id))
        .run();
      updated++;
    }
    links.push({ huntId: id, change, ids });
    afterWrite?.(id, row);
    // Old rows this one overlaps that no new row took: merged into it, so their marks move.
    const leftovers = (candidates[index] ?? []).map((o) => o.id).filter((o) => !handled.has(o));
    for (const o of leftovers) handled.add(o);
    deleted += absorbHunts(tx, id, leftovers);
  }
  writeAllLinks(tx, links);

  const gone = old.map((o) => o.id).filter((o) => !handled.has(o));
  for (const part of chunks(gone, IN_CHUNK)) {
    deleted += tx.delete(hunts).where(inArray(hunts.id, part)).returning({ id: hunts.id }).all().length;
  }
  return { inserted, updated, deleted };
}
