/** The season pages' facts (`domain/season-pages.ts`), for the app and for the server's own text of the page. */
import type { BookletProfile } from '../config/profile.js';
import {
  areaLines,
  groupBy,
  statewideTables,
  type SeasonAnimal,
  type SeasonArea,
  type SeasonHunt,
  type SeasonPage,
} from '../domain/season-pages.js';
import { seasonSummary, type SeasonSummary } from '../domain/season-summary.js';
import type { StoredHunt, Stores } from '../domain/stores.js';
import { NOT_SPECIFIED } from '../domain/vocabulary.js';
import { huntRules, isForEveryone, undatedText } from './public-pages.js';

type SeasonProfile = Pick<BookletProfile, 'seasonAnimals' | 'seasonZone' | 'weaponOrder'>;

export interface SeasonPageFacts extends SeasonPage {
  /** For the picture of a shared link; not in the API's answer. */
  readonly short: SeasonSummary['short'];
}

/** More than any animal has in a year (deer: about 1,300). */
const MAX_HUNTS = 20_000;
/** Nearly every area asks for it, so the page says it once. */
const SIGN_IN = 'Sign-in Required';

/** `key` as the address has it, in any case; null for an animal without a page. */
export const seasonAnimal = (profile: SeasonProfile, key: string): SeasonAnimal | null =>
  profile.seasonAnimals.find((a) => a.key === key.toLowerCase()) ?? null;

function seasonHunt(hunt: StoredHunt, place: string, zone = false): SeasonHunt {
  const undated = undatedText(hunt);
  return {
    animal: hunt.animal,
    weapon: hunt.weapon_type === NOT_SPECIFIED ? null : hunt.weapon_type,
    place,
    zone,
    from: undated === null ? hunt.start_date : null,
    to: undated === null ? hunt.end_date : null,
    undated,
    rules: huntRules(hunt).filter((rule) => rule !== SIGN_IN),
    notes: hunt.bag_limit_notes.trim(),
    forEveryone: isForEveryone(hunt),
  };
}

function statewideHunt(hunt: StoredHunt, zoneName: RegExp): SeasonHunt {
  const name = hunt.location_name;
  const zone = zoneName.exec(name)?.slice(1).find(Boolean);
  if (zone !== undefined) return seasonHunt(hunt, zone, true);
  // "Statewide (Private Lands)" is only about those.
  const part = /^Statewide(?: \((.+)\))?$/.exec(name);
  return seasonHunt(hunt, part ? (part[1] ?? '') : name);
}

export async function seasonPage(
  stores: Stores,
  profile: SeasonProfile,
  animal: SeasonAnimal,
  season: number,
): Promise<SeasonPageFacts> {
  const filter = { animals: animal.animals, seasonStartYears: [season] };
  const page = { sort: [{ key: 'start_date', descending: false }], limit: MAX_HUNTS } as const;
  const [state, open, lands] = await Promise.all([
    stores.hunts.searchHunts({ ...filter, scope: 'statewide' }, page),
    stores.hunts.searchHunts({ ...filter, scope: 'public' }, page),
    stores.publicLands.listDetailed(),
  ]);
  // In the profile's order of the animals: "duck, merganser and coot".
  const order = (h: StoredHunt): number => animal.animals.indexOf(h.animal);
  const statewide = [...state.hunts]
    .sort((a, b) => order(a) - order(b))
    .map((h) => statewideHunt(h, profile.seasonZone));

  const landOf = new Map(lands.map((l) => [l.id, l]));
  const areas = [
    ...groupBy(open.hunts, (h) => (h.publicLandId === null ? h.location_name : String(h.publicLandId))).values(),
  ]
    .flatMap((of): SeasonArea[] => {
      const [first] = of;
      if (!first) return [];
      const land = first.publicLandId === null ? undefined : landOf.get(first.publicLandId);
      const name = land?.name ?? first.location_name;
      return [
        {
          id: land?.id ?? null,
          name,
          counties: land?.counties ?? first.counties,
          lines: areaLines(of.map((h) => seasonHunt(h, h.location_name === name ? '' : h.location_name))),
        },
      ];
    })
    .sort((a, b) => a.name.localeCompare(b.name));

  const { short, ...summary } = seasonSummary(animal.word, statewide, {
    areas: areas.length,
    days: open.hunts.flatMap((h) =>
      h.start_date !== null && h.end_date !== null ? [{ from: h.start_date, to: h.end_date }] : [],
    ),
    duringOthers: open.hunts.filter((h) => h.origin === 'hog-rule').length > open.hunts.length / 2,
  });
  return { key: animal.key, season, summary, short, ...statewideTables(statewide, profile.weaponOrder), areas };
}
