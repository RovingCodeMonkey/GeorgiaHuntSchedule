/**
 * The words for antler scores as hunters see them (hunt cards, the table, the area page). Scores come
 * in eighths of an inch. An estimate (listed as one, the parent area's, or calculated) reads "~" and
 * is never shown above what was worked out: card figures round down. Pure.
 */
import type { HuntDto } from '../api/client';

type Antlers = NonNullable<HuntDto['antlers']>;
interface Score {
  readonly score_eighths: number;
  readonly non_typical: boolean;
}

export function isEstimateScore(a: Pick<Antlers, 'kind'>): boolean {
  return a.kind !== 'scored';
}

/** 1300 → "162 4/8"; 1296 → "162". */
function inches(eighths: number): string {
  const part = eighths % 8;
  return part === 0 ? String(eighths / 8) : `${String(Math.floor(eighths / 8))} ${String(part)}/8`;
}

/** "162 4/8″". */
export function inchesLabel(eighths: number): string {
  return `${inches(eighths)}″`;
}

/** The card's badge: "162″", or "~123″" for an estimate (whole inches, rounded down). */
export function badgeLabel(a: Antlers): string {
  return `${isEstimateScore(a) ? '~' : ''}${String(Math.floor(a.score_eighths / 8))}″`;
}

/** The badge in words, for its accessible name and Details. */
export function spokenLabel(a: Antlers): string {
  const rack = a.non_typical ? ', non-typical' : '';
  return isEstimateScore(a)
    ? `Estimated best buck about ${String(Math.floor(a.score_eighths / 8))} inches${rack}`
    : `Best buck on record ${inches(a.score_eighths)} inches${rack}`;
}

/** The table's figure: "162 4/8″ NT", or "~123″". */
export function tableLabel(a: Antlers): string {
  const figure = isEstimateScore(a) ? badgeLabel(a) : inchesLabel(a.score_eighths);
  return a.non_typical ? `${figure} NT` : figure;
}

/** "189″ non-typical". */
export function recordLabel(score: Score): string {
  return `${inchesLabel(score.score_eighths)}${score.non_typical ? ' non-typical' : ''}`;
}

/** "Pulaski 189″": the highest county record, after "County-wide:". */
export function countyLabel(county: NonNullable<Antlers['county']>): string {
  return `${county.county} ${inchesLabel(county.score_eighths)}`;
}

/** 1 → "1st", 2 → "2nd", 11 → "11th", 103 → "103rd". */
export function ordinal(n: number): string {
  const teen = n % 100 >= 11 && n % 100 <= 13;
  const suffix = teen ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
  return `${String(n)}${suffix}`;
}

/** The area's best-attended Deer hunt with buck history: the one the panel's success figure names. */
export function bestAttendedHunt(hunts: readonly HuntDto[]): HuntDto | null {
  let best: HuntDto | null = null;
  for (const hunt of hunts) {
    // No buck to take there: its rate says nothing about the area.
    if (hunt.specifications.includes('Antlerless Only')) continue;
    if (hunt.buck_history && hunt.buck_history.last_hunters > (best?.buck_history?.last_hunters ?? -1)) best = hunt;
  }
  return best;
}
