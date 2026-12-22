import { describe, expect, it } from 'vitest';
import {
  LINK_NAMES,
  sectionSummary,
  spanAccessibleName,
  spanHuntsBody,
  spanColumns,
  spanEnds,
  capWordsFit,
  spanKey,
  spanLabel,
  spansByAnimal,
  spanSearch,
  toCalendarBody,
  toMonthsBody,
} from '../../src/calendar/spans';
import { weekOf } from '../../src/calendar/window';
import { areaNames, calendarSpan } from '../msw/calendar';

const week = weekOf('2026-09-10');
/** Open all week (Monday Sep 7 to Sunday Sep 13): since Sep 1, until Sep 30. */
const running = calendarSpan({
  animal: 'Bear',
  icon: 'bear',
  from: '2026-09-07',
  to: '2026-09-13',
  opens: false,
  first_open: '2026-09-01',
  last_close: '2026-09-30',
  first_close: '2026-09-30',
  areas: 17,
});
const closing = calendarSpan({
  weapon_type: 'Firearms',
  from: '2026-09-07',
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
    expect(body).toEqual({ season: ['2026'], animal: ['Deer'], from: '2026-09-07', to: '2026-09-13' });
  });

  it('places a bar on its days, Monday = 1', () => {
    expect(spanColumns(calendarSpan(), week)).toEqual({ start: 6, end: 6 });
    expect(spanColumns(running, week)).toEqual({ start: 1, end: 7 });
    expect(spanColumns(closing, week)).toEqual({ start: 1, end: 3 });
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

  it('says whether the cap words fit inside a bar', () => {
    expect(capWordsFit(1, true, true)).toBe(false);
    expect(capWordsFit(1, false, true)).toBe(true);
    expect(capWordsFit(1, false, false)).toBe(false);
    expect(capWordsFit(2, false, false)).toBe(true);
    expect(capWordsFit(2, true, false)).toBe(false);
    expect(capWordsFit(3, true, false)).toBe(true);
  });

  it('keys a bar by its animal too', () => {
    const deer = calendarSpan();
    expect(spanKey(deer)).not.toBe(spanKey({ ...deer, animal: 'Bear' }));
  });

  it('labels a bar, and names it for screen readers', () => {
    expect(spanLabel(calendarSpan())).toEqual({ main: 'Archery · 138 areas', sub: 'Opens Sat · until Oct 16' });
    // The names go on lines under the bar; the title counts them.
    expect(spanLabel(closing)).toEqual({ main: 'Firearms · 2 areas', sub: 'Closes Wed · since Aug 15' });
    // One area: its name is the title.
    expect(
      spanLabel(calendarSpan({ animal: 'Dove', weapon_type: 'Not Specified', areas: 1, names: ['Dove Field WMA'] })),
    ).toEqual({ main: 'Dove Field WMA', sub: 'Opens Sat · until Oct 16' });
    expect(spanAccessibleName(running, week)).toBe(
      'Archery · 17 areas · since Sep 1 · until Sep 30; Bear, open all week',
    );
    expect(spanAccessibleName(calendarSpan(), week)).toBe(
      'Archery · 138 areas · Opens Sat · until Oct 16; Deer, opens Saturday, Sep 12',
    );
    expect(spanAccessibleName({ ...calendarSpan(), closes: true, last_close: '2026-09-12' }, week)).toBe(
      'Archery · 138 areas · Opens Sat · Closes Sat; Deer, opens and closes Saturday, Sep 12',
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
      start_date: '2026-09-07',
      end_date: '2026-09-09',
      animal: ['Deer'],
      animal_group: undefined,
      weapon: ['Firearms'],
      location_name: ['A WMA', 'B WMA'],
    });
    // Up to LINK_NAMES names go in the link; past that the animal, weapon and days pick the hunts.
    expect(spanSearch(calendarSpan({ areas: LINK_NAMES }))).toHaveProperty('location_name', areaNames(LINK_NAMES));
    expect(spanSearch(running)).not.toHaveProperty('location_name');
    // "Not Specified" is no weapon to filter by.
    expect(spanSearch(calendarSpan({ animal: 'Dove', weapon_type: 'Not Specified' }))).toMatchObject({
      animal: ['Dove'],
      weapon: undefined,
    });
  });

  it("searches a bar's hunts for the drawer: every area, the bar's days, a page at a time", () => {
    const body = spanHuntsBody(
      {
        season: ['2026'],
        animal: ['Deer', 'Bear'],
        weapon: ['Archery', 'Firearms'],
        start_date: '2026-12-01',
        include_undated: true,
        sort: ['start_date'],
        limit: 25,
        offset: 50,
      },
      running,
      10,
    );
    expect(body).toEqual({
      season: ['2026'],
      animal: ['Bear'],
      weapon: ['Archery'],
      start_date: '2026-09-07',
      end_date: '2026-09-13',
      location_name: areaNames(17),
      sort: ['start_date'],
      limit: 10,
      offset: 0,
    });
    const group = spanHuntsBody(
      { season: ['2026'], animal: ['Deer'] },
      calendarSpan({ animal: 'Small game', group: 'small-game', weapon_type: 'Not Specified' }),
      20,
    );
    expect(group).toMatchObject({ animal_group: ['small-game'], limit: 20 });
    expect(group).not.toHaveProperty('animal');
    expect(group).not.toHaveProperty('weapon');
  });

  it('sends the month rail the search for the whole hunt year', () => {
    expect(toMonthsBody({ season: ['2026'], animal: ['Deer'], end_date: '2027-01-01', limit: 25 })).toEqual({
      season: ['2026'],
      animal: ['Deer'],
    });
  });

  it('sums a folded section', () => {
    expect(sectionSummary([running, closing])).toBe('2 bars · 280 hunts · 19 areas');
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
    expect(spanLabel(span).main).toBe('Small Game Weapons · Rabbit, Squirrel · 138 areas');
  });
});
