import { describe, expect, it } from 'vitest';
import {
  spanAccessibleName,
  spanColumns,
  spanEnds,
  spanLabel,
  spansByAnimal,
  spanSearch,
  toCalendarBody,
} from '../../src/calendar/spans';
import { weekOf } from '../../src/calendar/window';
import { calendarSpan } from '../msw/calendar';

const week = weekOf('2026-09-10');
/** Open all week: since Sep 1, until Sep 30. */
const running = calendarSpan({
  animal: 'Bear',
  icon: 'bear',
  from: '2026-09-06',
  to: '2026-09-12',
  opens: false,
  first_open: '2026-09-01',
  last_close: '2026-09-30',
  first_close: '2026-09-30',
  areas: 17,
});
const closing = calendarSpan({
  weapon_type: 'Firearms',
  from: '2026-09-06',
  to: '2026-09-09',
  opens: false,
  closes: true,
  first_open: '2026-08-15',
  last_close: '2026-09-09',
  first_close: '2026-09-09',
  areas: 2,
  names: ['A WMA', 'B WMA'],
});

describe('calendar spans', () => {
  it('sends the search without its own dates, sort or paging', () => {
    const body = toCalendarBody(
      { season: ['2026'], animal: ['Deer'], start_date: '2026-12-01', sort: ['start_date'], limit: 25, offset: 0 },
      week,
    );
    expect(body).toEqual({ season: ['2026'], animal: ['Deer'], from: '2026-09-06', to: '2026-09-12' });
  });

  it('places a bar on its days, Sunday = 1', () => {
    expect(spanColumns(calendarSpan(), week)).toEqual({ start: 7, end: 7 });
    expect(spanColumns(running, week)).toEqual({ start: 1, end: 7 });
    expect(spanColumns(closing, week)).toEqual({ start: 1, end: 4 });
  });

  it('says the real ends of a bar that runs off the week', () => {
    expect(spanEnds(calendarSpan())).toEqual(['until Oct 16']);
    expect(spanEnds(running)).toEqual(['since Sep 1', 'until Sep 30']);
    expect(spanEnds(closing)).toEqual(['since Aug 15']);
    // Hunts merged into one bar close on different days.
    expect(spanEnds({ ...running, first_close: '2026-10-10', last_close: '2027-01-15' })).toEqual([
      'since Sep 1',
      'until Oct 10 – Jan 15',
    ]);
  });

  it('labels a bar, and names it for screen readers', () => {
    expect(spanLabel(calendarSpan())).toBe('Archery · 138 areas · Opens Sat · until Oct 16');
    expect(spanLabel(closing)).toBe('Firearms · A WMA, B WMA · Closes Wed · since Aug 15');
    expect(spanLabel(calendarSpan({ animal: 'Dove', weapon_type: 'Not Specified', areas: 1 }))).toBe(
      '1 area · Opens Sat · until Oct 16',
    );
    expect(spanAccessibleName(running, week)).toBe(
      'Bear · Archery at 17 areas, open all week, since Sep 1, until Sep 30',
    );
    expect(spanAccessibleName(calendarSpan(), week)).toBe(
      'Deer · Archery at 138 areas, opens Saturday, Sep 12, until Oct 16',
    );
    expect(spanAccessibleName({ ...calendarSpan(), closes: true, last_close: '2026-09-12' }, week)).toBe(
      'Deer · Archery at 138 areas, opens and closes Saturday, Sep 12',
    );
  });

  it("groups bars by animal in the API's order, and keeps openings or closings when asked", () => {
    const spans = [calendarSpan(), running, closing];
    expect(spansByAnimal(spans, undefined).map((s) => [s.animal, s.icon, s.spans.length])).toEqual([
      ['Deer', 'deer', 2],
      ['Bear', 'bear', 1],
    ]);
    expect(spansByAnimal(spans, 'open').map((s) => s.spans.map((x) => x.weapon_type))).toEqual([['Archery']]);
    expect(spansByAnimal(spans, 'close').map((s) => s.spans.map((x) => x.weapon_type))).toEqual([['Firearms']]);
  });

  it('opens the List view of a bar on its days', () => {
    expect(spanSearch(closing)).toEqual({
      view: 'list',
      when: 'dates',
      start_date: '2026-09-06',
      end_date: '2026-09-09',
      animal: ['Deer'],
      animal_group: undefined,
      weapon: ['Firearms'],
      location_name: ['A WMA', 'B WMA'],
    });
    expect(spanSearch(running)).not.toHaveProperty('location_name');
  });

  it("names a group bar's animals and links it to the group's hunts", () => {
    const span = calendarSpan({
      animal: 'Small game',
      group: 'small-game',
      animals: ['Rabbit', 'Squirrel'],
      weapon_type: 'Small Game Weapons',
      icon: 'squirrel',
    });
    expect(spanSearch(span)).toMatchObject({ animal: undefined, animal_group: ['small-game'] });
    expect(spanLabel(span)).toMatch(/^Small Game Weapons · Rabbit, Squirrel · 138 areas · /);
  });
});
