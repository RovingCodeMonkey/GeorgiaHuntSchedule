import { LAND_CHANGE_CHIPS, LAND_CHANGE_KINDS, type LandChangeKind } from '@ga-hunts/api/land-changes';
import type { LandChangeDto, LandChangeRowDto } from '../api/client';
import { seasonLabelShort } from '../search/format';

/**
 * New and expanded land, in words (pure). The API decides which lands are flagged and for which hunt
 * years (`landChangeFor`, two hunt years from the change); this file only words what it sends.
 */

export { LAND_CHANGE_CHIPS, LAND_CHANGE_KINDS, type LandChangeKind };

/** A search chip per kind the year has, in `LAND_CHANGE_KINDS` order. */
export interface LandChangeChip {
  readonly kind: LandChangeKind;
  readonly label: string;
}

export function landChangeChips(available: readonly string[]): LandChangeChip[] {
  return LAND_CHANGE_KINDS.filter((k) => available.includes(k)).map((kind) => ({
    kind,
    label: LAND_CHANGE_CHIPS[kind],
  }));
}

/** The chip's words for a URL value ("New area"), or the value itself. */
export function landChangeChipLabel(value: string): string {
  return (LAND_CHANGE_CHIPS as Readonly<Record<string, string>>)[value] ?? value;
}

type Change = Pick<LandChangeRowDto, 'kind' | 'season' | 'acres_before' | 'acres_after'>;

/** Acres added, rounded to tens: booklet acres are DNR's own round figures. */
function roundAcres(acres: number): string {
  return (Math.round(acres / 10) * 10).toLocaleString('en-US');
}

/**
 * What changed: "First open to hunting in 2026–27", "About 1,300 acres added for 2026–27 (now
 * 6,800)", or "Grew for 2026–27" when the acres aren't known.
 */
export function landChangeSentence(change: Change): string {
  const year = seasonLabelShort(change.season);
  if (change.kind === 'new') return `First open to hunting in ${year}.`;
  const { acres_before: before, acres_after: after } = change;
  if (before !== null && after !== null && after > before) {
    return `About ${roundAcres(after - before)} acres added for ${year} (now ${after.toLocaleString('en-US')}).`;
  }
  return `Grew for ${year}.`;
}

/** The area page's heading: "New for 2026–27", "Expanded for 2026–27". */
export function landChangeTitle(change: Pick<LandChangeRowDto, 'kind' | 'season'>): string {
  return `${change.kind === 'new' ? 'New' : 'Expanded'} for ${seasonLabelShort(change.season)}`;
}

/** The flag the area page shows for a hunt year: the latest one in reach (this year's or last year's). */
export function landChangeForSeason(
  changes: readonly LandChangeRowDto[],
  season: number,
): LandChangeRowDto | null {
  let best: LandChangeRowDto | null = null;
  for (const change of changes) {
    const age = season - change.season;
    if (age < 0 || age > 1) continue;
    if (!best || change.season > best.season || (change.season === best.season && change.kind === 'new')) {
      best = change;
    }
  }
  return best;
}

/** The Harvest tab's note for an Expanded land: earlier seasons were on a smaller area. */
export function expandedHarvestNote(changes: readonly LandChangeRowDto[]): string | null {
  const latest = changes.filter((c) => c.kind === 'expanded').sort((a, b) => b.season - a.season)[0];
  if (!latest) return null;
  return `Expanded in ${seasonLabelShort(latest.season)}: earlier seasons were on a smaller area.`;
}

/** A badge's accessible name: its words and what changed. */
export function landChangeAccessibleName(change: LandChangeDto): string {
  return `${change.label}: ${landChangeSentence(change)}`;
}
