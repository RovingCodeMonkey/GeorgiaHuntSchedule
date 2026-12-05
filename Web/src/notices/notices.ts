/**
 * County-wide rule notices (today Georgia DNR's CWD Management Area) as the API sends them on hunts
 * and public lands (`PlaceNotice`). Pure wording helpers; components are in components/notices/.
 */
import type { LocationType, NoticeKind, PlaceNotice } from '../api/client';

/** DNR's CWD page (the seed's `source_url`); its rules and the current county list. */
export const CWD_RULES_URL = 'https://georgiawildlife.com/CWD';

export const NOTICE_LABELS: Readonly<Record<NoticeKind, string>> = { cwd: 'CWD area' };

/** What the hunt covers, for "Part of this area / zone …". */
export type NoticePlace = 'area' | 'zone' | 'state';

export function noticePlaceOf(locationType: LocationType): NoticePlace {
  if (locationType === 'Statewide') return 'state';
  return locationType === 'County Zone' ? 'zone' : 'area';
}

/** "Lowndes County", "Lanier and Lowndes counties", "Cook, Lanier and Lowndes counties". */
export function countiesPhrase(counties: readonly string[]): string {
  if (counties.length === 1) return `${counties[0] ?? ''} County`;
  const head = counties.slice(0, -1).join(', ');
  return `${head} and ${counties.at(-1) ?? ''} counties`;
}

/** The notice's sentence ("Part of this area is in …"), without the link. */
export function noticeSentence(notice: PlaceNotice, place: NoticePlace): string {
  const counties = countiesPhrase(notice.counties);
  const where =
    place === 'state'
      ? `This hunt includes Georgia's Chronic Wasting Disease Management Area (${counties}).`
      : `Part of this ${place} is in Georgia's Chronic Wasting Disease Management Area (${counties}).`;
  return `${where} Carcass transport and testing rules apply.`;
}

/** The notices that apply to a land's hunts of these animals (CWD: deer only). */
export function noticesForAnimals(notices: readonly PlaceNotice[], animals: readonly string[]): PlaceNotice[] {
  const has = new Set(animals.map((a) => a.toLowerCase()));
  return notices.filter((n) => has.has(NOTICE_ANIMALS[n.kind]));
}

const NOTICE_ANIMALS: Readonly<Record<NoticeKind, string>> = { cwd: 'deer' };
