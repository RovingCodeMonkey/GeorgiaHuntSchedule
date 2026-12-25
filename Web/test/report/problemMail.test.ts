import { describe, expect, it } from 'vitest';
import { huntSubject, problemMail } from '../../src/report/problemMail';
import { huntDto } from '../msw/hunts';

const ORIGIN = 'https://hunts.example.org';

/** The mail as a mail program reads it. */
function read(link: string) {
  const url = new URL(link);
  return {
    to: url.pathname,
    subject: url.searchParams.get('subject') ?? '',
    body: (url.searchParams.get('body') ?? '').split('\r\n'),
  };
}

describe('the mail behind "Report a problem"', () => {
  it('names the hunt, its area and year', () => {
    const hunt = huntDto({
      id: 42,
      animal: 'Deer',
      weapon_type: 'Firearms',
      location_name: 'B. F. Grant & Cedar Creek WMA',
      public_land_id: 8,
      season_start_year: 2026,
      start_date: '2026-10-17',
      end_date: '2026-10-25',
      distance_miles: 12.3,
    });
    const mail = read(problemMail('help@hunts.example.org', huntSubject(hunt), ORIGIN));
    expect(mail.to).toBe('help@hunts.example.org');
    expect(mail.subject).toBe('Problem: Deer · Firearms at B. F. Grant & Cedar Creek WMA (2026–27)');
    expect(mail.body).toEqual([
      'What is wrong?',
      '',
      '',
      '',
      'Area: B. F. Grant & Cedar Creek WMA',
      'Hunt: Deer · Firearms (number 42)',
      expect.stringMatching(/^Dates on the site: .*Oct 17/),
      'Hunt year: 2026–27',
      `Page: ${ORIGIN}/hunt/georgia/area/8-b-f-grant-cedar-creek-wma`,
    ]);
    // Where the user is, or how far the hunt is from there, is nobody's business.
    expect(mail.body.join('\n')).not.toMatch(/12\.3|mile/);
  });

  it('names the area alone, and leaves out what isn’t known', () => {
    expect(read(problemMail('a@b.org', { area: 'Allatoona WMA', landId: 8, season: 2026 }, ORIGIN))).toEqual({
      to: 'a@b.org',
      subject: 'Problem: Allatoona WMA (2026–27)',
      body: [
        'What is wrong?',
        '',
        '',
        '',
        'Area: Allatoona WMA',
        'Hunt year: 2026–27',
        `Page: ${ORIGIN}/hunt/georgia/area/8-allatoona-wma`,
      ],
    });
    // A statewide season has no page of its own.
    expect(read(problemMail('a@b.org', { area: 'Statewide', landId: null, season: null }, ORIGIN))).toMatchObject({
      subject: 'Problem: Statewide',
      body: ['What is wrong?', '', '', '', 'Area: Statewide'],
    });
  });
});
