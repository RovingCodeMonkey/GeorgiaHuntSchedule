/**
 * Calendar files (RFC 5545 `.ics`), made in the browser: nothing about the user leaves the device.
 *
 * - `areaOpenings`: one all-day event per dated hunt opening at an area (the area page's seasons).
 * - `goingEvents`: one all-day event per range of days of each hunt marked Going (the whole hunt
 *   when the mark has no days).
 * - `buildCalendar`: the file itself: CRLF lines folded at 75 octets, escaped text, `DTSTART;VALUE=DATE`
 *   with the exclusive `DTEND` (the day after), and a `UID` fixed per hunt (and range), so
 *   importing a newer file updates the events instead of adding copies.
 *
 * Every event names the hunt's booklet page when known and says to confirm dates with the official
 * regulations: the booklet stays the authority.
 */
import type { HuntDto } from '../api/client';
import type { HuntMarkDto } from '../marks/marks';
import { dateRangeLabel, huntTitle } from '../search/format';

/** The right-hand side of every `UID`: fixed, so the same hunt always gets the same id. */
export const ICS_UID_DOMAIN = 'calendar.ga-hunts';

/** The reminder every event ends with. */
export const ICS_CONFIRM = 'Always confirm dates with the official Georgia DNR hunting regulations.';

/** One all-day event; `start` and `end` are ISO dates, both inclusive. */
export interface IcsEvent {
  readonly uid: string;
  readonly sequence: number;
  readonly start: string;
  readonly end: string;
  readonly summary: string;
  readonly description: string;
  readonly location?: string;
}

/** The events a file holds, and how many hunts were left out because DNR published no dates. */
export interface IcsEvents {
  readonly events: readonly IcsEvent[];
  readonly undated: number;
}

const CRLF = '\r\n';
/** RFC 5545 §3.1: lines longer than this many octets are folded. */
const LINE_OCTETS = 75;
const encoder = new TextEncoder();

/** RFC 5545 TEXT: backslash, semicolon and comma escaped; newlines as `\n`. */
export function escapeText(text: string): string {
  return text
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n|\r|\n/g, '\\n');
}

/**
 * Folds one content line at 75 octets (UTF-8), never inside a character: each continuation line
 * starts with a space, which counts toward its 75.
 */
export function foldLine(line: string): string {
  if (encoder.encode(line).length <= LINE_OCTETS) return line;
  const parts: string[] = [];
  let current = '';
  let octets = 0;
  for (const char of line) {
    const size = encoder.encode(char).length;
    const limit = parts.length === 0 ? LINE_OCTETS : LINE_OCTETS - 1;
    if (octets + size > limit) {
      parts.push(current);
      current = '';
      octets = 0;
    }
    current += char;
    octets += size;
  }
  parts.push(current);
  return parts.join(`${CRLF} `);
}

/** `2026-09-12` → `20260912`. */
export function icsDate(iso: string): string {
  return iso.replace(/-/g, '');
}

/** The day after an ISO date (an all-day event's `DTEND` is exclusive). */
export function dayAfter(iso: string): string {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

/** `20261217T173605Z`: when the file was made (`DTSTAMP`). */
export function icsStamp(at: Date): string {
  return at
    .toISOString()
    .replace(/\.\d{3}Z$/, 'Z')
    .replace(/[-:]/g, '');
}

/** The whole file: one `VCALENDAR` named `name`, CRLF line endings, every line folded. */
export function buildCalendar(events: readonly IcsEvent[], name: string, at: Date): string {
  const stamp = icsStamp(at);
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Georgia Hunts//Hunting seasons//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeText(name)}`,
    ...events.flatMap((e) => [
      'BEGIN:VEVENT',
      `UID:${e.uid}`,
      `SEQUENCE:${String(e.sequence)}`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${icsDate(e.start)}`,
      `DTEND;VALUE=DATE:${icsDate(dayAfter(e.end))}`,
      `SUMMARY:${escapeText(e.summary)}`,
      `DESCRIPTION:${escapeText(e.description)}`,
      ...(e.location ? [`LOCATION:${escapeText(e.location)}`] : []),
      'TRANSP:TRANSPARENT',
      'END:VEVENT',
    ]),
    'END:VCALENDAR',
  ];
  return lines.map(foldLine).join(CRLF) + CRLF;
}

/** "Georgia DNR regulations booklet, PDF page 34". */
export function bookletPageLine(page: number): string {
  return `Georgia DNR regulations booklet, PDF page ${String(page)}`;
}

/** A file name from a title: "Allatoona WMA 2026–27" → "allatoona-wma-2026-27.ics". */
export function icsFileName(title: string): string {
  const slug = title
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `${slug || 'hunts'}.ics`;
}

type AreaHunt = Pick<
  HuntDto,
  | 'id'
  | 'animal'
  | 'weapon_type'
  | 'location_name'
  | 'start_date'
  | 'end_date'
  | 'specifications_text'
  | 'bag_limit_notes'
  | 'source_page'
>;

/**
 * One all-day event on the opening day of each dated hunt at an area, titled
 * "Deer · Archery opens: Allatoona WMA" (the animal alone when the booklet names no weapon).
 * Undated hunts are counted, not listed.
 */
export function areaOpenings(hunts: readonly AreaHunt[], landName: string): IcsEvents {
  const events: IcsEvent[] = [];
  let undated = 0;
  for (const hunt of hunts) {
    const dates = dateRangeLabel(hunt.start_date, hunt.end_date);
    if (hunt.start_date === null || dates === null) {
      undated += 1;
      continue;
    }
    // A hunt listed under another name ("Lake Allatoona") keeps both; "Allatoona WMA (Ga. Power)" says it already.
    const place = hunt.location_name.includes(landName) ? hunt.location_name : `${landName} · ${hunt.location_name}`;
    events.push({
      uid: `hunt-${String(hunt.id)}-opens@${ICS_UID_DOMAIN}`,
      sequence: 0,
      start: hunt.start_date,
      end: hunt.start_date,
      summary: `${huntTitle(hunt)} opens: ${landName}`,
      description: [
        `${huntTitle(hunt)} at ${place}: ${dates}.`,
        ...(hunt.specifications_text.trim() ? [hunt.specifications_text.trim()] : []),
        ...(hunt.bag_limit_notes.trim() ? [hunt.bag_limit_notes.trim()] : []),
        bookletPageLine(hunt.source_page),
        ICS_CONFIRM,
      ].join('\n'),
      location: place,
    });
  }
  return { events, undated };
}

/** Seconds since 2026-01-01 (UTC): grows with every change to a mark, and fits `SEQUENCE`. */
const SEQUENCE_EPOCH = Date.UTC(2026, 0, 1);

/** A `SEQUENCE` from when a mark last changed: the same mark always gets the same number. */
export function markSequence(updatedAt: string): number {
  const at = Date.parse(updatedAt);
  return Number.isNaN(at) ? 0 : Math.max(0, Math.floor((at - SEQUENCE_EPOCH) / 1000));
}

type GoingMark = Pick<
  HuntMarkDto,
  'hunt_id' | 'status' | 'days' | 'updated_at' | 'location_name' | 'animal' | 'weapon_type' | 'start_date' | 'end_date'
>;

/**
 * One all-day event per range of days of each hunt marked Going, or one for the whole hunt when
 * the mark has no days, titled "Going: Deer · Archery at Allatoona WMA". `pages` gives the
 * hunts' booklet pages where known. Going hunts without dates are counted, not listed.
 */
export function goingEvents(marks: readonly GoingMark[], pages: ReadonlyMap<number, number>): IcsEvents {
  const events: IcsEvent[] = [];
  let undated = 0;
  for (const mark of marks) {
    if (mark.status !== 'going') continue;
    const season = dateRangeLabel(mark.start_date, mark.end_date);
    const ranges =
      mark.days ??
      (mark.start_date !== null && mark.end_date !== null ? [{ from: mark.start_date, to: mark.end_date }] : []);
    if (ranges.length === 0) {
      undated += 1;
      continue;
    }
    const page = pages.get(mark.hunt_id);
    ranges.forEach((range, index) => {
      events.push({
        uid: `going-${String(mark.hunt_id)}-${String(index)}@${ICS_UID_DOMAIN}`,
        sequence: markSequence(mark.updated_at),
        start: range.from,
        end: range.to,
        summary: `Going: ${huntTitle(mark)} at ${mark.location_name}`,
        description: [
          ...(mark.days ? [`Your days: ${dateRangeLabel(range.from, range.to) ?? range.from}.`] : []),
          ...(season ? [`Season: ${season}.`] : []),
          ...(page === undefined ? [] : [bookletPageLine(page)]),
          ICS_CONFIRM,
        ].join('\n'),
        location: mark.location_name,
      });
    });
  }
  return { events, undated };
}
