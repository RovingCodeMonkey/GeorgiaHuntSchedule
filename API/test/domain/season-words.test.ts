import { describe, expect, it } from 'vitest';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import { isOffSeason, seasonPhase } from '../../src/domain/season-phase.js';
import { beforeText, endedText, namesLine, seasonHeading, type FirstOpening } from '../../src/domain/season-words.js';

const DATES = { season: 2026, opens: '2026-08-14', closes: '2027-05-31' };
const FIRST: FirstOpening = { date: '2026-08-14', animals: ['Alligator'], areas: 1, area: 'Altamaha WMA' };

describe('the season’s phase', () => {
  it('counts the first and last day as in season, and knows nothing without dates', () => {
    const phases = ['2026-08-13', '2026-08-14', '2027-05-31', '2027-06-01'].map((day) => seasonPhase(DATES, day));
    expect(phases).toEqual(['before', 'in', 'in', 'ended']);
    expect(seasonPhase(null, '2027-06-01')).toBe('in');
    expect([null, ...phases].map(isOffSeason)).toEqual([false, true, false, false, true]);
  });
});

describe('the season’s words', () => {
  it('say that a season has ended and when the next dates come', () => {
    expect(seasonHeading('ended', 2026)).toBe('The 2026–27 season has ended');
    expect(endedText('Georgia', DATES, georgiaProfile.regulations)).toBe(
      'Public-land hunting closed May 31. Georgia DNR usually releases the new booklet in August, and the 2027–28 dates will be here soon after.',
    );
  });

  it('say what opens first, where, and in how many days', () => {
    expect(seasonHeading('before', 2026)).toBe('The 2026–27 dates are in');
    expect(beforeText(FIRST, '2026-08-10')).toBe(
      'Nothing is open on public land yet. The first hunt opens Fri, Aug 14, in 4 days: alligator, at Altamaha WMA.',
    );
    expect(beforeText(FIRST, '2026-08-13')).toContain('Fri, Aug 14, tomorrow: alligator');
    // The server's page is kept longer than a day.
    expect(beforeText(FIRST, null)).toContain('opens Fri, Aug 14: alligator');
  });

  it('name two animals, or two and "others", and count several areas', () => {
    const opening = (...animals: string[]): string => beforeText({ ...FIRST, animals, areas: 17, area: null }, null);
    expect(opening('Squirrel', 'Raccoon')).toContain(': squirrel and raccoon, at 17 areas.');
    expect(opening('Squirrel', 'Raccoon', 'Opossum')).toContain(': squirrel, raccoon and others, at 17 areas.');
    expect(opening('Canada Goose')).toContain(': Canada goose, at');
    expect(namesLine(['Squirrel', 'Raccoon', 'Canada Goose'])).toBe('Squirrel, raccoon, Canada goose');
  });
});
