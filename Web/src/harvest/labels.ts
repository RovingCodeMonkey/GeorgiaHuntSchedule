/** Labels for harvest results. Pure. */
import type { HarvestStatDto } from '../api/client';
import { dateRangeLabel } from '../search/format';
import type { HarvestAnimal } from './schema';

/** "Archery · Youth · Bonus": the weapon and the label's tags. */
export function huntLabel(row: Pick<HarvestStatDto, 'weaponType' | 'tags'>): string {
  return [row.weaponType, ...row.tags].join(' · ');
}

/** The statistic's dates, or "Whole season" when DNR reports the weapon's season as one. */
export function harvestDates(row: Pick<HarvestStatDto, 'startDate' | 'endDate'>): string {
  return dateRangeLabel(row.startDate, row.endDate) ?? 'Whole season';
}

/** "deer" / "bear" / "bears". */
export function gameNoun(animal: HarvestAnimal, count: number): string {
  return animal === 'Bear' ? (count === 1 ? 'bear' : 'bears') : 'deer';
}

/** Relative change as "▲ 12%" / "▼ 4%" / "No change"; null without a comparison. */
export function changeLabel(rate: number | null): string | null {
  if (rate === null) return null;
  const pct = Math.round(rate * 100);
  if (pct === 0) return 'No change';
  return `${pct > 0 ? '▲' : '▼'} ${String(Math.abs(pct))}%`;
}

/** Change in a success rate, in percentage points: "▲ 2 pts" / "▼ 1 pt" / "No change". */
export function pointsLabel(now: number | null, before: number | null): string | null {
  if (now === null || before === null) return null;
  const pts = Math.round((now - before) * 100);
  if (pts === 0) return 'No change';
  return `${pts > 0 ? '▲' : '▼'} ${String(Math.abs(pts))} ${Math.abs(pts) === 1 ? 'pt' : 'pts'}`;
}

/** Up is green, down red, no change grey. */
export function changeColor(label: string | null): string {
  if (label?.startsWith('▲')) return 'teal';
  if (label?.startsWith('▼')) return 'red';
  return 'dimmed';
}
