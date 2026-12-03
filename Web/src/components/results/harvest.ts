/**
 * Labels for a hunt's harvest history: check-in results of earlier seasons (Georgia DNR WMA hunt
 * summaries). "Success" is harvest ÷ hunters; the average weighs recent seasons most. Pure.
 */
import type { HuntDto } from '../../api/client';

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

/** 0.184 → "18%"; under half a percent but above zero → "<1%"; null → null. */
export function percentLabel(rate: number | null): string | null {
  if (rate === null) return null;
  if (rate > 0 && rate < 0.005) return '<1%';
  return `${String(Math.round(rate * 100))}%`;
}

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
 * The hunt card's line: "2025: 85 deer by 461 hunters (18%) · avg 21% over 6 seasons", or null
 * without history. The average is left out when it covers only the one season.
 */
export function historyLine(h: History): string | null {
  if (h.last_season === null || h.last_hunters === null || h.last_harvest === null) return null;
  const game = h.animal === 'Bear' ? (h.last_harvest === 1 ? 'bear' : 'bears') : h.animal.toLowerCase();
  const hunters = `${h.last_hunters.toLocaleString()} ${h.last_hunters === 1 ? 'hunter' : 'hunters'}`;
  const success = percentLabel(h.last_success);
  let line = `${String(h.last_season)}: ${h.last_harvest.toLocaleString()} ${game} by ${hunters}`;
  if (success) line += ` (${success})`;
  const average = percentLabel(h.avg_success);
  if (average && h.avg_seasons !== null && h.avg_seasons > 1) {
    line += ` · avg ${average} over ${String(h.avg_seasons)} seasons`;
  }
  return line;
}
