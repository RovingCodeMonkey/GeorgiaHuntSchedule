import type { BookletProfile } from '../config/profile.js';
import { animalIcon } from '../domain/calendar.js';
import { areaLineRules, areaLines, areaSamples, type AreaLine } from '../domain/hunt-areas.js';
import type { PlacedArea, Stores } from '../domain/stores.js';
import { huntLandChanges } from '../services/land-changes.js';
import { huntNotices } from '../services/notices.js';
import { toLandMapDto, type AreaCardDto, type AreaLineDto } from './dto/hunts.js';

type AreaProfile = Pick<BookletProfile, 'quickFilters' | 'animalGroups' | 'animalIcons' | 'weaponOrder'>;

/** One page of areas as their cards show them, in the order given. */
export async function areaCards(
  stores: Stores,
  profile: AreaProfile,
  areas: readonly PlacedArea[],
): Promise<AreaCardDto[]> {
  if (areas.length === 0) return [];
  const rules = areaLineRules(profile.quickFilters, profile.animalGroups);
  const rows = areas.map((area) => ({ area, samples: areaSamples(area.hunts) }));
  const landIds = areas.flatMap((a) => (a.publicLandId === null ? [] : [a.publicLandId]));
  const wanted = new Set(
    rows.flatMap(({ samples: { card, notice } }) => (notice === null ? [card] : [card, notice])),
  );
  const samples = await stores.hunts.getHunts([...wanted]);
  const hunts = new Map(samples.map((h) => [h.id, h]));
  const [names, targets, changes, notices] = await Promise.all([
    stores.publicLands.namesOf(landIds),
    stores.publicLands.mapTargets(landIds),
    huntLandChanges(stores, samples),
    huntNotices(stores, samples),
  ]);
  return rows.flatMap(({ area, samples: { card, notice } }): AreaCardDto[] => {
    const hunt = hunts.get(card);
    // Missing only when the data has just changed.
    if (!hunt) return [];
    const land = area.publicLandId;
    return [
      {
        public_land_id: land,
        name: (land === null ? undefined : names.get(land)) ?? hunt.location_name,
        location_type: hunt.location_type,
        season_start_year: hunt.seasonStartYear,
        distance_miles: area.miles,
        hunt_count: area.hunts.length,
        lines: areaLines(area.hunts, rules, profile.weaponOrder).map((line) => toAreaLineDto(line, profile)),
        land_change: changes.get(card) ?? null,
        notices: notice === null ? [] : (notices.get(notice) ?? []),
        land_map: land === null ? null : toLandMapDto(targets.get(land)),
      },
    ];
  });
}

function toAreaLineDto({ days, iconName, ...line }: AreaLine, profile: AreaProfile): AreaLineDto {
  return {
    key: line.key,
    label: line.label,
    icon: animalIcon(iconName, profile.animalIcons),
    named: line.named,
    names: line.names,
    days: days && {
      first_open: days.firstOpen,
      last_open: days.lastOpen,
      first_close: days.firstClose,
      last_close: days.lastClose,
    },
  };
}
