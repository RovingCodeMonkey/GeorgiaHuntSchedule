/**
 * "Home safe" from someone's own phone: its automation (an iPhone's Shortcuts, a Samsung routine) calls the site when it gets
 * home, with a key of its owner's. Pure. A phone can come home without its owner, and a wrong "home safe" is worse than none,
 * so it only marks someone who has clearly been out, and it never ends an alarm the others were told about: then the site
 * says where the phone is, and a person still confirms it. Plan: docs/history/2026-12-trips-home-safe-shortcuts.md.
 */
import { createHash, randomBytes } from 'node:crypto';
import { isAlarm, type TripDueState } from './trip-due.js';
import { byTapped, isBack, statusOf, type TripEventState } from './trip-events.js';

/** Told apart from other keys at a glance, also by tools that look for leaked ones. */
const PREFIX = 'gahome_';
const TOKEN = /^gahome_[\w-]{43}$/;

/** Shown once, as it is made. */
export const newHomeToken = (): string => PREFIX + randomBytes(32).toString('base64url');

/** The database holds only this: a random token of 256 bits needs no slow hash. */
export const homeTokenHash = (token: string): string => createHash('sha256').update(token).digest('hex');

/** The token of an `Authorization: Bearer …` header; null when it doesn't read as one. */
export function homeTokenOf(authorization: string | undefined): string | null {
  const token = /^Bearer\s+(\S+)\s*$/i.exec(authorization ?? '')?.[1] ?? '';
  return TOKEN.test(token) ? token : null;
}

/** What the user sees of their own; the token itself is never shown again. */
export interface HomeShortcut {
  readonly createdAt: string;
  /** When a phone last got through with it, on a trip or not. */
  readonly lastUsedAt: string | null;
}

/**
 * Someone who only said "Leaving" may be back for what they forgot, or their phone is still on the Wi-Fi while they load the
 * truck. Before this long, the site asks instead of believing the phone.
 */
export const PHONE_SURE_AFTER_MS = 2 * 60 * 60_000;

/**
 * - `home`: home safe, as if they had tapped it.
 * - `report`: the others were told that they are overdue: say that the phone got home, and leave the alarm on.
 * - `ask`: "Are you home?", and nothing changes.
 */
export type PhoneHomeMove = 'home' | 'report' | 'ask';

/**
 * What it means for one trip that someone's phone got home; null when it means nothing there. `events` are the lines about
 * them since they joined. `othersTold`: of this alarm.
 */
export function phoneHomeMove(
  events: readonly TripEventState[],
  due: TripDueState | null,
  othersTold: boolean,
  now: Date,
): PhoneHomeMove | null {
  const alarm = isAlarm(due);
  if (alarm && othersTold) return due.phoneHomeAt === null ? 'report' : null;
  const status = statusOf(events);
  if (status !== null && isBack(status.state)) return null;
  // They said they would be home by a time that has passed.
  if (alarm && due.what === 'home') return 'home';
  // Never checked in: a phone that comes home the evening before a trip says nothing about the trip.
  if (status === null) return null;
  if (status.state === 'leaving' && status.toHome) return 'home';
  const said = events.filter((e) => !e.removed).sort(byTapped);
  const out = said.slice(said.findLastIndex((e) => isBack(e.kind)) + 1);
  const first = out.find((e) => e.kind === 'leaving' || e.kind === 'arrived' || e.kind === 'out');
  const long = first !== undefined && now.getTime() - Date.parse(first.at) >= PHONE_SURE_AFTER_MS;
  return long || out.some((e) => e.kind === 'arrived') ? 'home' : 'ask';
}
