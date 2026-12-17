import { describe, expect, it } from 'vitest';
import {
  areaOpenings,
  buildCalendar,
  dayAfter,
  escapeText,
  foldLine,
  goingEvents,
  icsFileName,
  markSequence,
  type IcsEvent,
} from '../../src/calendar/ics';
import { goingSearchBody } from '../../src/marks/useGoingCalendar';

const encoder = new TextEncoder();

const hunt = (
  over: Partial<Parameters<typeof areaOpenings>[0][number]> = {},
): Parameters<typeof areaOpenings>[0][number] => ({
  id: 7,
  animal: 'Deer',
  weapon_type: 'Archery',
  location_name: 'Allatoona WMA',
  start_date: '2026-09-12',
  end_date: '2026-10-09',
  specifications_text: 'Sign-in required',
  bag_limit_notes: '',
  source_page: 34,
  ...over,
});

const mark = (
  over: Partial<Parameters<typeof goingEvents>[0][number]> = {},
): Parameters<typeof goingEvents>[0][number] => ({
  hunt_id: 7,
  status: 'going',
  days: null,
  updated_at: '2026-01-01T00:01:40.000Z',
  location_name: 'Allatoona WMA',
  animal: 'Deer',
  weapon_type: 'Archery',
  start_date: '2026-09-12',
  end_date: '2026-10-09',
  ...over,
});

const event: IcsEvent = {
  uid: 'hunt-1-opens@calendar.ga-hunts',
  sequence: 0,
  start: '2026-12-31',
  end: '2026-12-31',
  summary: 'Duck opens: Altamaha WMA',
  description: 'Line one\nLine two',
};

describe('escapeText', () => {
  it('escapes backslash, semicolon and comma, and writes newlines as \\n', () => {
    expect(escapeText('a\\b; c, d\ne')).toBe('a\\\\b\\; c\\, d\\ne');
  });
});

describe('foldLine', () => {
  it('leaves short lines alone', () => {
    expect(foldLine('SUMMARY:Short')).toBe('SUMMARY:Short');
  });

  it('folds at 75 octets, each continuation starting with a space', () => {
    const line = `DESCRIPTION:${'x'.repeat(200)}`;
    const parts = foldLine(line).split('\r\n');
    expect(parts.length).toBeGreaterThan(2);
    for (const part of parts) expect(encoder.encode(part).length).toBeLessThanOrEqual(75);
    expect(parts.slice(1).every((p) => p.startsWith(' '))).toBe(true);
    expect(parts.map((p, i) => (i === 0 ? p : p.slice(1))).join('')).toBe(line);
  });

  it('never splits a multi-byte character', () => {
    const line = `SUMMARY:${'·'.repeat(80)}`;
    const parts = foldLine(line).split('\r\n');
    for (const part of parts) {
      expect(encoder.encode(part).length).toBeLessThanOrEqual(75);
      expect(part).not.toContain('�');
    }
    expect(parts.map((p, i) => (i === 0 ? p : p.slice(1))).join('')).toBe(line);
  });
});

describe('dates', () => {
  it('gives the day after, across months and years', () => {
    expect(dayAfter('2026-09-12')).toBe('2026-09-13');
    expect(dayAfter('2026-12-31')).toBe('2027-01-01');
    expect(dayAfter('2028-02-28')).toBe('2028-02-29');
  });
});

describe('buildCalendar', () => {
  it('writes an all-day event with an exclusive end, CRLF lines and a final CRLF', () => {
    const file = buildCalendar([event], 'Altamaha WMA 2026–27', new Date('2026-12-17T17:36:05.123Z'));
    expect(file.endsWith('\r\n')).toBe(true);
    expect(file.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/);
    const lines = file.split('\r\n');
    expect(lines[0]).toBe('BEGIN:VCALENDAR');
    expect(lines).toContain('VERSION:2.0');
    expect(lines).toContain('X-WR-CALNAME:Altamaha WMA 2026–27');
    expect(lines).toContain('UID:hunt-1-opens@calendar.ga-hunts');
    expect(lines).toContain('SEQUENCE:0');
    expect(lines).toContain('DTSTAMP:20261217T173605Z');
    expect(lines).toContain('DTSTART;VALUE=DATE:20261231');
    expect(lines).toContain('DTEND;VALUE=DATE:20270101');
    expect(lines).toContain('DESCRIPTION:Line one\\nLine two');
    expect(lines.at(-2)).toBe('END:VCALENDAR');
  });
});

describe('icsFileName', () => {
  it('makes a plain file name', () => {
    expect(icsFileName('Allatoona WMA 2026–27')).toBe('allatoona-wma-2026-27.ics');
    expect(icsFileName('B. F. Grant WMA')).toBe('b-f-grant-wma.ics');
    expect(icsFileName('···')).toBe('hunts.ics');
  });
});

describe('areaOpenings', () => {
  it('makes one event on each opening day, naming the booklet page, and counts undated hunts', () => {
    const { events, undated } = areaOpenings(
      [
        hunt(),
        hunt({ id: 8, weapon_type: 'Not Specified', animal: 'Squirrel', start_date: null, end_date: null }),
        hunt({ id: 9, animal: 'Duck', weapon_type: 'Not Specified', location_name: 'Allatoona WMA (Ga. Power)' }),
      ],
      'Allatoona WMA',
    );
    expect(undated).toBe(1);
    expect(events.map((e) => e.summary)).toEqual(['Deer · Archery opens: Allatoona WMA', 'Duck opens: Allatoona WMA']);
    const [deer, duck] = events;
    expect(deer).toMatchObject({
      uid: 'hunt-7-opens@calendar.ga-hunts',
      sequence: 0,
      start: '2026-09-12',
      end: '2026-09-12',
    });
    expect(deer?.description).toContain('Sep 12 – Oct 9, 2026');
    expect(deer?.description).toContain('Sign-in required');
    expect(deer?.description).toContain('PDF page 34');
    expect(deer?.description).toContain('confirm dates with the official Georgia DNR');
    expect(deer?.location).toBe('Allatoona WMA');
    expect(duck?.location).toBe('Allatoona WMA (Ga. Power)');
    const [lake] = areaOpenings([hunt({ location_name: 'Lake Allatoona' })], 'Allatoona WMA').events;
    expect(lake?.location).toBe('Allatoona WMA · Lake Allatoona');
    expect(lake?.description).toContain('Deer · Archery at Allatoona WMA · Lake Allatoona: Sep 12 – Oct 9, 2026.');
  });

  it('gives the same hunt the same UID every time', () => {
    expect(areaOpenings([hunt()], 'Allatoona WMA')).toEqual(areaOpenings([hunt()], 'Allatoona WMA'));
  });
});

describe('goingEvents', () => {
  it('makes one event per range of days, with a UID per hunt and range', () => {
    const { events } = goingEvents(
      [
        mark({
          days: [
            { from: '2026-09-12', to: '2026-09-13' },
            { from: '2026-09-19', to: '2026-09-20' },
          ],
        }),
      ],
      new Map([[7, 34]]),
    );
    expect(events.map((e) => [e.uid, e.start, e.end])).toEqual([
      ['going-7-0@calendar.ga-hunts', '2026-09-12', '2026-09-13'],
      ['going-7-1@calendar.ga-hunts', '2026-09-19', '2026-09-20'],
    ]);
    expect(events[0]?.summary).toBe('Going: Deer · Archery at Allatoona WMA');
    expect(events[0]?.description).toContain('Your days: Sep 12 – Sep 13, 2026');
    expect(events[0]?.description).toContain('PDF page 34');
    expect(events[0]?.sequence).toBe(100);
  });

  it('covers the whole hunt when the mark has no days, and leaves out other marks and undated hunts', () => {
    const { events, undated } = goingEvents(
      [
        mark(),
        mark({ hunt_id: 8, status: 'interested' }),
        mark({ hunt_id: 9, start_date: null, end_date: null }),
        mark({ hunt_id: 10, weapon_type: 'Not Specified', animal: 'Feral Hog' }),
      ],
      new Map(),
    );
    expect(undated).toBe(1);
    expect(events.map((e) => [e.uid, e.start, e.end])).toEqual([
      ['going-7-0@calendar.ga-hunts', '2026-09-12', '2026-10-09'],
      ['going-10-0@calendar.ga-hunts', '2026-09-12', '2026-10-09'],
    ]);
    expect(events[1]?.summary).toBe('Going: Feral Hog at Allatoona WMA');
    expect(events[0]?.description).not.toContain('Your days');
    expect(events[0]?.description).not.toContain('PDF page');
  });

  it('derives SEQUENCE from when the mark changed, the same every time', () => {
    expect(markSequence('2026-01-01T00:01:40.000Z')).toBe(100);
    expect(markSequence('2026-03-01T00:00:00.000Z')).toBeGreaterThan(markSequence('2026-02-01T00:00:00.000Z'));
    expect(markSequence('2025-06-01T00:00:00.000Z')).toBe(0);
    expect(markSequence('not a date')).toBe(0);
  });
});

describe('goingSearchBody', () => {
  it('searches the Going hunts in each year that has one, or nothing without any', () => {
    expect(
      goingSearchBody([
        { status: 'going', season_start_year: 2026 },
        { status: 'interested', season_start_year: 2024 },
        { status: 'going', season_start_year: 2025 },
        { status: 'going', season_start_year: 2026 },
      ]),
    ).toEqual({ season: ['2025', '2026'], marks: ['going'], limit: 1000, offset: 0 });
    expect(goingSearchBody([{ status: 'interested', season_start_year: 2026 }])).toBeNull();
  });
});
