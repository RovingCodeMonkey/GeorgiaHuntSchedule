import type { BookletProfile } from '../config/profile.js';
import type { ExcerptRef } from '../domain/booklet.js';
import {
  DEER_ONLY_TAGS,
  HuntRecordSchema,
  type DraftHunt,
  type HuntRecord,
  type LocationType,
  type RawDateRange,
  type SpecificationTag,
} from '../domain/hunt.js';
import { resolveSeasonDate } from '../domain/season-dates.js';

const PUBLIC_AREA_TYPES: ReadonlySet<LocationType> = new Set(['WMA', 'PFA', 'VPA', 'State Park', 'Federal Land']);
const SPECIES_SEPARATOR = /\s*(?:&|\/|,|\band\b)\s*/i;

export interface NormalizeResult {
  readonly records: HuntRecord[];
  /** Each record's booklet excerpt and lines, by position in `records` (null: none, e.g. an LLM row). */
  readonly excerpts: (ExcerptRef | null)[];
  readonly warnings: string[];
}

/**
 * Flattens drafts into export rows:
 *  - one row per animal (multi-species entries such as "Deer & Bear" are split);
 *  - one row per date range ("Sept. 12-18, Sept. 26-Oct. 16" → two rows);
 *  - deer-only qualifiers (Buck Only, Bonus, Antler Restricted…) stay on deer rows;
 *  - notes naming one species of a multi-species entry stay on that species' row;
 *  - derived tags: "Quota: N", "Days: Wed, Sat", sign-in on public land;
 *  - years from the season rule; duplicate rows removed.
 */
export function normalizeDrafts(
  drafts: readonly DraftHunt[],
  seasonStartYear: number,
  profile: BookletProfile,
): NormalizeResult {
  const warnings: string[] = [];
  const records: HuntRecord[] = [];
  const excerpts: (ExcerptRef | null)[] = [];
  const seen = new Map<string, number>();

  for (const draft of drafts) {
    const animals = splitAnimals(draft.animals);
    for (const animal of animals) {
      const tags = tagsFor(draft, animal, profile);
      const notes = notesFor(draft.bag_limit_notes, animal, animals, profile);
      const ranges: (RawDateRange | null)[] = draft.date_ranges.length > 0 ? [...draft.date_ranges] : [null];

      for (const range of ranges) {
        let start: string | null = null;
        let end: string | null = null;
        if (range) {
          try {
            start = resolveSeasonDate(range.start, seasonStartYear);
            end = resolveSeasonDate(range.end, seasonStartYear);
          } catch (err) {
            warnings.push(`${draft.location_name}: ${err instanceof Error ? err.message : String(err)}`);
            continue;
          }
        }
        const candidate = {
          location_type: draft.location_type,
          location_name: draft.location_name,
          counties: [...draft.counties],
          animal,
          weapon_type: draft.weapon_type,
          start_date: start,
          end_date: end,
          specifications: tags,
          bag_limit_notes: notes,
          source_page: draft.page,
          source_text: draft.source_text,
        };
        const parsed = HuntRecordSchema.safeParse(candidate);
        if (!parsed.success) {
          warnings.push(
            `Dropped invalid row for ${draft.location_name} (${animal}): ${parsed.error.issues[0]?.message ?? ''}`,
          );
          continue;
        }
        const key = JSON.stringify([candidate.location_name, animal, candidate.weapon_type, start, end, tags]);
        const at = seen.get(key);
        if (at !== undefined) {
          excerpts[at] = mergeRefs(excerpts[at] ?? null, draft.excerpt ?? null);
          continue;
        }
        seen.set(key, records.length);
        records.push(parsed.data);
        excerpts.push(draft.excerpt ?? null);
      }
    }
  }
  return { records, excerpts, warnings };
}

/** A duplicate row's lines join the kept row's when both come from one excerpt. */
function mergeRefs(kept: ExcerptRef | null, other: ExcerptRef | null): ExcerptRef | null {
  if (!kept || kept.key !== other?.key) return kept ?? other;
  return { key: kept.key, lines: [...new Set([...kept.lines, ...other.lines])].sort((a, b) => a - b) };
}

/** Splits any combined animal labels that slipped through ("Deer & Bear", "Squirrel/Rabbit"). */
export function splitAnimals(animals: readonly string[]): string[] {
  return [
    ...new Set(
      animals
        .flatMap((a) => a.split(SPECIES_SEPARATOR))
        .map((a) => a.trim())
        .filter(Boolean),
    ),
  ];
}

function tagsFor(draft: DraftHunt, animal: string, profile: BookletProfile): string[] {
  let tags: SpecificationTag[] = [...draft.specifications];
  if (animal !== 'Deer') tags = tags.filter((t) => !DEER_ONLY_TAGS.has(t));
  if (animal !== 'Bear') tags = tags.filter((t) => t !== 'Bear Only');
  if (draft.dates_not_published && !tags.includes('Dates Not Published')) tags.push('Dates Not Published');
  if (draft.follows_state_season && !tags.includes('State Season')) tags.push('State Season');
  if (
    PUBLIC_AREA_TYPES.has(draft.location_type) &&
    profile.listings.signInRequiredAnimals.includes(animal) &&
    !tags.includes('Sign-in Required')
  ) {
    tags.push('Sign-in Required');
  }

  const out: string[] = [...new Set(tags)];
  if (draft.quota_slots !== null) {
    if (!out.includes('Quota')) out.push('Quota');
    out.push(`Quota: ${draft.quota_slots}`);
  }
  if (draft.weekdays.length > 0) out.push(`Days: ${draft.weekdays.join(', ')}`);
  return out;
}

/**
 * For multi-species drafts, drops note sentences that name another species of
 * the same entry but not this one ("Bag limit: 1 deer" stays off the bear row).
 */
function notesFor(notes: string, animal: string, siblings: readonly string[], profile: BookletProfile): string {
  if (siblings.length < 2 || notes === '') return notes;
  const others = siblings.filter((a) => a !== animal);
  const mentions = (sentence: string, name: string): boolean => {
    const aliases = Object.entries(profile.listings.speciesAliases)
      .filter(([, canonical]) => canonical === name)
      .map(([alias]) => alias);
    return [name.toUpperCase(), ...aliases].some((a) => new RegExp(`\\b${a}S?\\b`, 'i').test(sentence));
  };
  return notes
    .split(/(?<=[.;])\s+/)
    .filter((s) => mentions(s, animal) || !others.some((o) => mentions(s, o)))
    .join(' ')
    .trim();
}
