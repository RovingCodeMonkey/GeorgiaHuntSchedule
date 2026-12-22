/** Wording for DNR check-in results: harvest results, the area page and the hunts' history. Pure. */
import type { HarvestStatDto } from '../api/client';
import { dateRangeLabel, isUnspecifiedWeapon } from '../search/format';

/** Under the harvest results and the area page's harvest: where the figures come from and how to read them. */
export const HARVEST_SOURCE_NOTE =
  'Check-in results as Georgia DNR reported them (WMA Hunt Summaries). Hunters are check-ins: one person in three ' +
  'hunts counts three times. Success is harvest ÷ hunters, so it passes 100% where hunters may take more than one ' +
  '(bonus hunts).';

/** 0.184 → "18%"; under half a percent but above zero → "<1%"; null → null. */
export function percentLabel(rate: number | null): string | null {
  if (rate === null) return null;
  if (rate > 0 && rate < 0.005) return '<1%';
  return `${String(Math.round(rate * 100))}%`;
}

/** "Archery · Youth · Bonus": the weapon (unless unspecified) and the label's tags. */
export function huntLabel(row: Pick<HarvestStatDto, 'weaponType' | 'tags'>): string {
  const parts = isUnspecifiedWeapon(row.weaponType) ? row.tags : [row.weaponType, ...row.tags];
  return parts.join(' · ');
}

/** The statistic's dates, or "Whole season" when DNR reports the weapon's season as one. */
export function harvestDates(row: Pick<HarvestStatDto, 'startDate' | 'endDate'>): string {
  return dateRangeLabel(row.startDate, row.endDate) ?? 'Whole season';
}

/** "deer" / "bear" / "bears"; other animals in lower case ("turkey"). */
export function gameNoun(animal: string, count: number): string {
  if (animal === 'Bear') return count === 1 ? 'bear' : 'bears';
  return animal.toLowerCase();
}

/** A hunt's latest season in a calendar row: "1,335 hunters · 151 deer"; null without figures. */
export function lastSeasonLabel(hunt: {
  readonly animal: string;
  readonly last_hunters: number | null;
  readonly last_harvest: number | null;
}): string | null {
  if (hunt.last_hunters === null || hunt.last_harvest === null) return null;
  const hunters = `${hunt.last_hunters.toLocaleString()} ${hunt.last_hunters === 1 ? 'hunter' : 'hunters'}`;
  return `${hunters} · ${hunt.last_harvest.toLocaleString()} ${gameNoun(hunt.animal, hunt.last_harvest)}`;
}

/** "58 bucks · 12 does", or null when DNR didn't split the harvest (bears, some deer rows). */
export function bucksDoesLabel(bucks: number | null, does: number | null): string | null {
  if (bucks === null || does === null) return null;
  return `${bucks.toLocaleString()} ${bucks === 1 ? 'buck' : 'bucks'} · ${does.toLocaleString()} ${does === 1 ? 'doe' : 'does'}`;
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
