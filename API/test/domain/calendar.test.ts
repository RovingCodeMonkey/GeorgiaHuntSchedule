import { describe, expect, it } from 'vitest';
import { animalIcon, calendarSpans, orderSpans, type CalendarHuntGroup } from '../../src/domain/calendar.js';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';

const week = { from: '2026-09-06', to: '2026-09-12' };
const group = (over: Partial<CalendarHuntGroup>): CalendarHuntGroup => ({
  animal: 'Deer',
  weaponType: 'Archery',
  startDate: '2026-09-01',
  endDate: '2026-09-30',
  locationName: 'A WMA',
  hunts: 1,
  ...over,
});

describe('calendarSpans', () => {
  it('leaves out hunts outside the window and clips the rest to it', () => {
    const spans = calendarSpans(
      [
        group({ startDate: '2026-08-01', endDate: '2026-09-05' }),
        group({ startDate: '2026-09-13', endDate: '2026-09-20' }),
        group({ startDate: '2026-09-05', endDate: '2026-09-06' }),
        group({ startDate: '2026-09-12', endDate: '2026-09-30' }),
      ],
      week,
    );
    expect(spans.map((s) => [s.from, s.to, s.opens, s.closes])).toEqual([
      ['2026-09-06', '2026-09-06', false, true],
      ['2026-09-12', '2026-09-12', true, false],
    ]);
  });

  it('counts the same area once across its hunts', () => {
    const [span] = calendarSpans([group({ hunts: 2 }), group({ startDate: '2026-08-20', hunts: 1 })], week);
    expect(span).toMatchObject({ areas: 1, hunts: 3, names: ['A WMA'], firstOpen: '2026-08-20' });
  });

  it("folds a picked group's animals into one bar under its label; other animals keep their own", () => {
    const smallGame = georgiaProfile.animalGroups.filter((g) => g.key === 'small-game');
    const spans = calendarSpans(
      [
        group({ animal: 'Squirrel', weaponType: 'Small Game Weapons' }),
        group({ animal: 'Raccoon', weaponType: 'Small Game Weapons', locationName: 'B WMA' }),
        group({ animal: 'Deer' }),
      ],
      week,
      smallGame,
    );
    expect(spans).toMatchObject([
      { animal: 'Small game', group: 'small-game', animals: ['Raccoon', 'Squirrel'], areas: 2, hunts: 2 },
      { animal: 'Deer', group: null, animals: ['Deer'] },
    ]);
    expect(animalIcon('Small game', georgiaProfile.animalIcons)).toBe('squirrel');
  });
});

describe('orderSpans', () => {
  it('puts weapons outside the order after it, by name', () => {
    const spans = calendarSpans(
      [
        group({ weaponType: 'Small Game Weapons' }),
        group({ weaponType: 'Falconry' }),
        group({ weaponType: 'Firearms' }),
        group({ weaponType: 'Primitive Weapons' }),
      ],
      week,
    );
    expect(orderSpans(spans, georgiaProfile.weaponOrder).map((s) => s.weaponType)).toEqual([
      'Primitive Weapons',
      'Firearms',
      'Falconry',
      'Small Game Weapons',
    ]);
  });
});

describe('animalIcon', () => {
  it("uses the profile's map, else a paw", () => {
    expect(animalIcon('Snow Goose', georgiaProfile.animalIcons)).toBe('duck');
    expect(animalIcon('Feral Hog', georgiaProfile.animalIcons)).toBe('hog');
    expect(animalIcon('Bobcat', georgiaProfile.animalIcons)).toBe('paw');
  });
});
