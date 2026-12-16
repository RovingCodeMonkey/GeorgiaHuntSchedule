/**
 * Feral hog hunts made by DNR's rule (`HuntDto.hog_rule`): on WMAs and National Forest land hogs may
 * be taken during the other seasons there, with those seasons' weapons. Pure wording.
 */
import type { HogRuleDto } from '@ga-hunts/api/rpc';
import { dateRangeLabel, huntTitle } from '../search/format';

type HogSeason = HogRuleDto['seasons'][number];

/** Animals whose seasons read with their weapon ("deer archery"); others by the animal alone ("turkey"). */
const WEAPON_NAMED = new Set(['deer', 'bear']);

/** A season as the hog line names it: "deer archery", "bear firearms", "turkey", "squirrel". */
export function hogSeasonName(season: Pick<HogSeason, 'animal' | 'weapon_type'>): string {
  const animal = season.animal.trim().toLowerCase();
  const weapon = season.weapon_type.trim().toLowerCase();
  if (!WEAPON_NAMED.has(animal) || weapon === '' || weapon === 'not specified') return animal;
  return `${animal} ${weapon}`;
}

/** "a", "a and b", "a, b and c". */
function listed(items: readonly string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} and ${items.at(-1) ?? ''}`;
}

/**
 * The card's line: "During deer archery season", "During deer archery and turkey seasons"; null
 * when the hunt isn't a hog-rule hunt.
 */
export function hogRuleLine(rule: HogRuleDto | null): string | null {
  if (!rule || rule.seasons.length === 0) return null;
  const names = [...new Set(rule.seasons.map(hogSeasonName))];
  return `During ${listed(names)} ${names.length === 1 ? 'season' : 'seasons'}`;
}

/** Each season in Details: "Deer · Archery: Sep 12 – Oct 9, 2026" (omits "Not Specified"). */
export function hogSeasonLines(rule: HogRuleDto | null): string[] {
  if (!rule) return [];
  return rule.seasons.map(
    (s) => `${huntTitle(s)}: ${dateRangeLabel(s.start_date, s.end_date) ?? 'dates not published'}`,
  );
}
