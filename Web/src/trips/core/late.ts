/**
 * The words for someone who missed their time (pure): the question they get, and what the others need three hours after
 * it. Nothing here says that they are somewhere, only where they were last. The steps are the API's (`trip-due`).
 */
import type { TripLateDto, TripQuestionDto, TripStatusDto } from '@ga-hunts/api/rpc';
import {
  countyWords,
  easternMoment,
  easternTime,
  firstName,
  nameList,
  placeWords,
  tripClock,
  tripMoment,
  tripSentence,
  type DueAnswer,
} from '@ga-hunts/api/trip-events';
import { dueWhere, toField } from './checkIn';
import type { TripDto, TripPersonDto, TripPlanDto } from './plan';

// ---------------------------------------------------------------------------
// The question
// ---------------------------------------------------------------------------

/** What the site asks, in the words of its panel and of the page an email's button opens. */
export interface QuestionWords {
  readonly title: string;
  readonly text: string;
  readonly back: string;
  readonly later: string;
}

type Question = Pick<TripQuestionDto, 'what' | 'place'>;

/** "at camp" for a tent or RV of the trip, "at Food plot stand" for another place, '' when nobody said where. */
function backAt({ place }: Question, plans: readonly TripPlanDto[]): string {
  if (place === null) return '';
  const kind = plans.find((p) => p.id === place.item_id)?.kind;
  return ` at ${kind === 'tent' || kind === 'rv' ? 'camp' : placeWords(place)}`;
}

/** What the first button says: it checks them in there, so it names the place. */
export const backWords = (question: Question, plans: readonly TripPlanDto[] = []): string =>
  question.what === 'home' ? 'I’m home safe' : `I’m back${backAt(question, plans)}`;

const ALONE = 'You’re the only one on this trip, so there is nobody for us to tell.';

/** The panel's words at each step; `others`: first names of who is told. */
export function questionWords(
  question: TripQuestionDto,
  plans: readonly TripPlanDto[],
  others: readonly string[],
  now: Date,
): QuestionWords {
  const said = tripClock(question.at, now);
  const who = nameList(others);
  const tells = question.tells_at === null ? '' : tripClock(question.tells_at, now);
  const buttons = { back: backWords(question, plans), later: '1 more hour' };
  switch (question.step) {
    case 1:
      return {
        ...buttons,
        title: question.what === 'home' ? 'Are you home?' : `Are you back${backAt(question, plans)}?`,
        text:
          `You said ${said}. ${question.next_at === null ? 'Soon' : `At ${tripClock(question.next_at, now)}`} you’ll show as ` +
          `overdue and we’ll ask again. ${others.length === 0 ? ALONE : `At ${tells} we’ll tell ${who}.`}`,
      };
    case 2:
      return {
        ...buttons,
        title: 'You’re overdue. Are you OK?',
        text:
          `You said ${said}, and the trip now shows you as overdue. ` +
          (others.length === 0 ? ALONE : `At ${tells} we’ll tell ${who}, and show them where you were last.`),
      };
    case 3:
      return {
        ...buttons,
        title: 'You’re 3 hours overdue. Are you OK?',
        text:
          `You said ${said}. ` +
          (others.length === 0
            ? ALONE
            : `We told ${who}, and the trip shows them where you were last. Answer, and we tell them that you’re OK.`),
      };
  }
}

/** On the page an email's button opens: "You said Camp, site 14 by 6:30 PM today (Sun, Dec 27)." */
export function saidWords(question: Pick<TripQuestionDto, 'what' | 'place' | 'at'>, now: Date): string {
  const where = question.what === 'home' ? 'home ' : question.place ? `${placeWords(question.place)} ` : '';
  return `You said ${where}by ${tripMoment(question.at, now)}.`;
}

/** After an answer: "You’re back at Camp, site 14.", "We’ll ask you again at 7:45 PM." */
export function answeredWords(answer: DueAnswer, question: Question, backBy: string | null, now: Date): string {
  if (answer === 'not_going') return 'You didn’t go.';
  if (answer === 'later') {
    return backBy === null ? 'We’ll ask you again in an hour.' : `We’ll ask you again at ${tripClock(backBy, now)}.`;
  }
  return question.what === 'home' ? 'You’re home safe.' : `You’re back${backAt(question, [])}.`;
}

// ---------------------------------------------------------------------------
// Three hours later: what the others need
// ---------------------------------------------------------------------------

/** One thing to try, or to tell a ranger. */
export interface Clue {
  readonly title: string;
  readonly about: string | null;
}

export interface SearchWords {
  /** "Sam said back at Camp, site 14 by 6:30 PM. We asked at 6:30 PM and 7:30 PM and got no answer." */
  readonly said: string;
  readonly last: Clue;
  readonly vehicle: Clue | null;
  /** Their phone got home by itself, and nobody heard from them. */
  readonly phoneHome: Clue | null;
  /** What to name to 911: "Seminole County, Georgia", or coordinates; null when nothing is known. */
  readonly where: string | null;
}

/** "30.76120, -84.87010": what 911 can type in. */
export const coordinates = (at: { readonly lat: number; readonly lon: number }): string =>
  `${at.lat.toFixed(5)}, ${at.lon.toFixed(5)}`;

/** The last word of someone, never as where they are. */
export function lastClue(first: string, status: Omit<TripStatusDto, 'user_id'>, now: Date): Clue {
  const phone = status.late?.search?.phone ?? null;
  const heard =
    status.heard && status.state !== 'out'
      ? `${status.heard.name} heard from ${first} at ${tripClock(status.heard.at, now)}`
      : null;
  const dot = phone ? `${first}’s phone at ${tripClock(phone.at, now)} is the red dot on the map` : null;
  const about = (...parts: readonly (string | null)[]): string | null =>
    parts.filter((p) => p !== null).join(' · ') || null;
  if (status.state === null || status.since === null) {
    return { title: `${first} hasn’t checked in on this trip`, about: about(dot) };
  }
  const since = tripClock(status.since, now);
  if (status.state === 'out') {
    return {
      title: status.heard ? `${status.heard.name} heard from ${first} at ${since}` : `Last heard from at ${since}`,
      about: about(`${first} never said where`, dot),
    };
  }
  const { place } = status;
  const words = place === null ? 'on the way' : place.kind === 'home' ? 'heading home' : placeWords(place);
  const area = place && place.kind !== 'private' && place.area && place.area !== place.name ? `in ${place.area}` : null;
  return {
    title: `Last check-in: ${status.state === 'leaving' && place && place.kind !== 'home' ? 'heading to ' : ''}${words}`,
    about: about(since, area, heard, dot),
  };
}

function vehicleClue(status: TripStatusDto, now: Date): Clue | null {
  const contact = status.late?.search?.contact;
  const looks = [contact?.vehicle ?? '', contact?.tag ? `tag ${contact.tag}` : ''].filter(Boolean).join(', ');
  const { vehicle } = status;
  if (!vehicle) return looks ? { title: `Vehicle: ${looks}`, about: null } : null;
  const parts = [looks, vehicle.note, `since ${tripClock(vehicle.since, now)}`].filter(Boolean);
  return { title: `Vehicle: ${placeWords(vehicle.place)}`, about: parts.join(' · ') };
}

/** Where the last place was, when it is in no county: where the phone was, else a pin or vehicle this user may see. */
function lastSpot(status: TripStatusDto, plans: readonly TripPlanDto[]): { lat: number; lon: number } | null {
  return (
    status.late?.search?.phone ??
    plans.find((p) => p.id === status.place?.item_id)?.spot ??
    status.vehicle?.spot ??
    null
  );
}

/** "back at Camp, site 14", "home", "back": what someone late had said, after "expected to be". */
export const dueBack = (late: Pick<TripLateDto, 'what' | 'place'>): string =>
  late.what === 'home' || !late.place ? dueWhere(late) : `back ${dueWhere(late)}`;

/** What the others need to find someone, once they were told; null before that. */
export function searchWords(
  person: TripPersonDto,
  status: TripStatusDto,
  plans: readonly TripPlanDto[],
  now: Date,
): SearchWords | null {
  const { late } = status;
  if (!late?.search) return null;
  const first = firstName(person.user.name);
  const asked = [late.asked_at, late.overdue_at].flatMap((at) => (at === null ? [] : [tripClock(at, now)]));
  const county = countyWords(late.search.counties);
  const spot = county ? null : lastSpot(status, plans);
  return {
    said:
      `${first} said ${dueBack(late)} by ${tripClock(late.at, now)}.` +
      (asked.length === 0 ? '' : ` We asked at ${asked.join(' and ')} and got no answer.`),
    last: lastClue(first, status, now),
    vehicle: vehicleClue(status, now),
    phoneHome: late.phone_home_at
      ? {
          title: `${first}’s phone got home at ${tripClock(late.phone_home_at, now)}`,
          about: `Nobody has heard from ${first}, so call to be sure`,
        }
      : null,
    where: county ? `${county}, Georgia` : spot ? coordinates(spot) : null,
  };
}

/** The phones of those the others were told about, for the map: "Sam’s phone, 2:48 PM". */
export function lastPhones(
  trip: Pick<TripDto, 'now' | 'people'>,
  now: Date,
): { readonly id: string; readonly lat: number; readonly lon: number; readonly label: string }[] {
  return trip.now.flatMap(({ user_id: id, late }) => {
    const phone = late?.search?.phone;
    const name = trip.people.find((p) => p.user.id === id)?.user.name;
    if (!phone || name === undefined) return [];
    return [{ id, lat: phone.lat, lon: phone.lon, label: `${firstName(name)}’s phone, ${tripClock(phone.at, now)}` }];
  });
}

/** Whom someone heard from, and who says so. */
export interface HeardFrom {
  /** The whole name of whoever they heard from. */
  readonly name: string;
  /** They were due home from the trip, not back at a place. */
  readonly toHome: boolean;
  /** Who says it: someone on the trip, or someone following from home, by what they are called there. */
  readonly by: { readonly member: string } | { readonly follower: string };
}

/** What everyone reads once this user has heard from someone: "Dale says Sam is OK. Back by 10:30 PM." */
export function heardSentence(
  { name, toHome, by }: HeardFrom,
  how: 'out' | 'home',
  backBy: Date | null,
  now: Date,
): string {
  return (
    tripSentence(
      {
        kind: how,
        about: { id: 'about', name },
        by: 'member' in by ? { id: 'by', name: by.member } : null,
        follower: 'follower' in by ? { name: by.follower } : null,
        place: how === 'out' && toHome ? { kind: 'home', name: 'Home', area: null } : null,
        from: null,
        backBy: backBy?.toISOString() ?? null,
      },
      (iso) => tripClock(iso, now),
    ) ?? ''
  );
}

// ---------------------------------------------------------------------------
// The home-by time, with its day
// ---------------------------------------------------------------------------

/** "2026-12-30T20:00", for a day-and-time field, in Georgia's time. */
export const toMomentField = (at: Date): string => `${easternTime(at).day}T${toField(at)}`;

/** The moment such a field shows, or null for an empty one. */
export function fromMomentField(value: string): Date | null {
  const found = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})/.exec(value);
  return found ? easternMoment(found[1] ?? '', Number(found[2]) * 60 + Number(found[3])) : null;
}
