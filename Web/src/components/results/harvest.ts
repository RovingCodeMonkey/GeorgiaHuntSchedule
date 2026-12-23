/**
 * Labels for a hunt's harvest history: check-in results of earlier seasons (Georgia DNR WMA hunt
 * summaries). "Success" is harvest ÷ hunters; the average weighs recent seasons most. Pure.
 */
import type { HuntDto } from '../../api/client';
import { gameNoun, percentLabel } from '../../harvest/labels';
import { countLabel } from '../../search/format';

type History = Pick<
  HuntDto,
  | 'season_start_year'
  | 'animal'
  | 'last_season'
  | 'last_hunters'
  | 'last_harvest'
  | 'last_success'
  | 'avg_success'
  | 'avg_seasons'
  | 'avg_first_season'
>;

/** True when the latest figures are not from the season just before the hunt's. */
export function lastSeasonIsOlder(h: History): boolean {
  return h.last_season !== null && h.last_season !== h.season_start_year - 1;
}

/**
 * What the average covers: "Weighted toward recent seasons (7 since 2019); small hunts lean toward
 * the typical rate", or null without history. The API adds 30 hunters at the typical rate for the
 * animal and weapon, so a hunt with few hunters isn't ranked on luck.
 */
export function averageHint(h: History): string | null {
  if (h.avg_seasons === null || h.avg_first_season === null) return null;
  const covers =
    h.avg_seasons === 1
      ? `From the ${String(h.avg_first_season)} season`
      : `Weighted toward recent seasons (${String(h.avg_seasons)} since ${String(h.avg_first_season)})`;
  return `${covers}; small hunts lean toward the typical rate`;
}

/**
 * `historyLine` counting bucks only, for "Trophy bucks + success": "2025: 105 bucks by 417 hunters
 * (25%) · avg 26% over 6 seasons". Null without buck history.
 */
export function buckHistoryLine(h: Pick<HuntDto, 'buck_history'>): string | null {
  const b = h.buck_history;
  if (!b) return null;
  const success = percentLabel(b.last_hunters > 0 ? b.last_harvest / b.last_hunters : null);
  let line = `${String(b.last_season)}: ${b.last_harvest.toLocaleString()} ${b.last_harvest === 1 ? 'buck' : 'bucks'} by ${countLabel(b.last_hunters, 'hunter')}`;
  if (success) line += ` (${success})`;
  const average = percentLabel(b.avg_success);
  if (average && b.avg_seasons > 1) line += ` · avg ${average} over ${String(b.avg_seasons)} seasons`;
  return line;
}

/**
 * The hunt card's line: "2025: 85 deer by 461 hunters (18%) · avg 21% over 6 seasons", or null
 * without history. The average is left out when it covers only the one season.
 */
export function historyLine(h: History): string | null {
  if (h.last_season === null || h.last_hunters === null || h.last_harvest === null) return null;
  const success = percentLabel(h.last_success);
  let line = `${String(h.last_season)}: ${h.last_harvest.toLocaleString()} ${gameNoun(h.animal, h.last_harvest)} by ${countLabel(h.last_hunters, 'hunter')}`;
  if (success) line += ` (${success})`;
  const average = percentLabel(h.avg_success);
  if (average && h.avg_seasons !== null && h.avg_seasons > 1) {
    line += ` · avg ${average} over ${String(h.avg_seasons)} seasons`;
  }
  return line;
}
