import { describe, expect, it } from 'vitest';
import {
  friendBarAccessibleName,
  friendBarLabel,
  friendBars,
  mineEmptyTitle,
  myBarAccessibleName,
  myBarLabel,
  myBarLink,
  myBars,
  myBarsByAnimal,
  nextPlanned,
  undatedCount,
  undatedNote,
} from '../../src/calendar/mine';
import { weekOf } from '../../src/calendar/window';
import { friendMark, huntMark } from '../msw/auth';

// Allatoona WMA deer archery, Sep 12 – Oct 16, 2026 (Saturday to Friday).
const whole = huntMark({ hunt_id: 1 });
const batches = huntMark({
  hunt_id: 2,
  days: [
    { from: '2026-09-12', to: '2026-09-16' },
    { from: '2026-09-19', to: '2026-09-20' },
  ],
});
const bear = huntMark({
  hunt_id: 3,
  status: 'interested',
  animal: 'Bear',
  icon: 'bear',
  location_name: 'Cohutta WMA',
  public_land_id: 9,
  start_date: '2026-09-14',
  end_date: '2026-09-14',
});
const zone = huntMark({
  hunt_id: 4,
  public_land_id: null,
  location_type: 'County Zone',
  location_name: 'Northern Zone',
  weapon_type: 'Firearms',
  start_date: '2026-10-17',
  end_date: '2027-01-01',
});
const undated = huntMark({ hunt_id: 5, start_date: null, end_date: null });
const lastYear = huntMark({ hunt_id: 6, season_start_year: 2025, start_date: '2025-09-13', end_date: '2025-10-17' });

describe('My hunts bars', () => {
  it('draws a whole-hunt mark over the hunt and a mark with days over each range, clipped to the week', () => {
    const first = myBars([whole, batches], 2026, undefined, weekOf('2026-09-07'));
    expect(first.map((b) => [b.mark.hunt_id, b.from, b.to, b.opens, b.closes, b.daysSet])).toEqual([
      [1, '2026-09-12', '2026-09-13', true, false, false],
      [2, '2026-09-12', '2026-09-13', true, false, true],
    ]);
    const second = myBars([whole, batches], 2026, undefined, weekOf('2026-09-14'));
    expect(second.map((b) => [b.mark.hunt_id, b.from, b.to, b.opens, b.closes])).toEqual([
      [1, '2026-09-14', '2026-09-20', false, false],
      [2, '2026-09-14', '2026-09-16', false, true],
      [2, '2026-09-19', '2026-09-20', true, true],
    ]);
    // A week the ranges skip has no bar for that mark.
    expect(myBars([batches], 2026, undefined, weekOf('2026-09-21'))).toEqual([]);
  });

  it('keeps only the hunt year, the choice, and hunts with dates', () => {
    const week = weekOf('2026-09-14');
    const marks = [whole, bear, undated, lastYear];
    expect(myBars(marks, 2026, undefined, week).map((b) => b.mark.hunt_id)).toEqual([3, 1]);
    expect(myBars(marks, 2026, 'going', week).map((b) => b.mark.hunt_id)).toEqual([1]);
    expect(myBars(marks, 2026, 'interested', week).map((b) => b.mark.hunt_id)).toEqual([3]);
    expect(myBars(marks, 2025, undefined, weekOf('2025-09-15')).map((b) => b.mark.hunt_id)).toEqual([6]);
    expect(undatedCount(marks, 2026, undefined)).toBe(1);
    expect(undatedCount(marks, 2026, 'interested')).toBe(0);
    expect(undatedNote(1)).toBe('1 marked hunt has no dates yet.');
    expect(undatedNote(2)).toBe('2 marked hunts have no dates yet.');
    expect(undatedNote(0)).toBeNull();
  });

  it('never shows an Ignored mark: ignoring a hunt is not a plan', () => {
    const week = weekOf('2026-09-14');
    const ignored = huntMark({ hunt_id: 7, status: 'ignored' });
    const ignoredUndated = huntMark({ hunt_id: 8, status: 'ignored', start_date: null, end_date: null });
    const marks = [whole, ignored, ignoredUndated];
    expect(myBars(marks, 2026, undefined, week).map((b) => b.mark.hunt_id)).toEqual([1]);
    expect(undatedCount(marks, 2026, undefined)).toBe(0);
    expect(nextPlanned([ignored], 2026, undefined, '2026-09-01')).toBeNull();
  });

  it('groups bars by animal in the order their first bar comes', () => {
    // Both start on Monday: "Bear · Archery" sorts first.
    const sections = myBarsByAnimal(myBars([whole, batches, bear], 2026, undefined, weekOf('2026-09-14')));
    expect(sections.map((s) => [s.animal, s.icon, s.bars.length])).toEqual([
      ['Bear', 'bear', 1],
      ['Deer', 'deer', 3],
    ]);
  });

  it('labels a bar with its place, status and where it really runs', () => {
    const [wholeBar] = myBars([whole], 2026, undefined, weekOf('2026-09-07'));
    const [daysBar] = myBars([batches], 2026, undefined, weekOf('2026-09-14'));
    const [bearBar] = myBars([bear], 2026, undefined, weekOf('2026-09-14'));
    if (!wholeBar || !daysBar || !bearBar) throw new Error('bars expected');
    expect(myBarLabel(wholeBar)).toBe('Archery · Allatoona WMA · Going · until Oct 16');
    expect(myBarLabel(daysBar)).toBe('Archery · Allatoona WMA · Going · your days Sep 12–16');
    expect(myBarLabel(bearBar)).toBe('Archery · Cohutta WMA · Interested');
    expect(myBarAccessibleName(daysBar)).toBe(
      'Deer · Archery at Allatoona WMA, Going, Monday, Sep 14 to Wednesday, Sep 16, your days Sep 12–16',
    );
    expect(myBarAccessibleName(bearBar)).toBe('Bear · Archery at Cohutta WMA, Interested, Monday, Sep 14');
  });

  it('links to the area page, or to the List on the hunt’s own side for a hunt without a land', () => {
    const [areaBar] = myBars([whole], 2026, undefined, weekOf('2026-09-07'));
    const [zoneBar] = myBars([zone], 2026, undefined, weekOf('2026-10-19'));
    if (!areaBar || !zoneBar) throw new Error('bars expected');
    expect(myBarLink(areaBar)).toEqual({ kind: 'area', publicLandId: 7, season: 2026 });
    expect(myBarLink(zoneBar)).toEqual({
      kind: 'list',
      search: {
        view: 'list',
        scope: 'statewide',
        season: 2026,
        when: 'dates',
        start_date: '2026-10-17',
        end_date: '2027-01-01',
        animal: ['Deer'],
        weapon: ['Firearms'],
        location_name: ['Northern Zone'],
      },
    });
  });

  it('finds the next planned day after the days shown', () => {
    expect(nextPlanned([whole, batches, zone], 2026, undefined, '2026-09-13')).toBe('2026-09-19');
    expect(nextPlanned([whole, batches, zone], 2026, 'interested', '2026-09-13')).toBeNull();
    expect(nextPlanned([zone], 2026, undefined, '2027-01-03')).toBeNull();
  });

  it('says what is missing when nothing is marked', () => {
    expect(mineEmptyTitle(undefined)).toBe('No Going or Interested hunts in this hunt year');
    expect(mineEmptyTitle('going')).toBe('No Going hunts in this hunt year');
  });

  it("draws friends' Going trips on hunts the user hasn't planned, to join", () => {
    const sam = { id: 'u-sam', name: 'Sam', image: null };
    const trip = {
      friend: sam,
      mark: friendMark({
        user_id: sam.id,
        hunt_id: 5,
        location_name: 'Piedmont NWR',
        days: [{ from: '2026-09-11', to: '2026-09-13' }],
      }),
    };
    const onMine = { friend: sam, mark: friendMark({ user_id: sam.id, hunt_id: 1 }) };
    const interested = { friend: sam, mark: friendMark({ user_id: sam.id, hunt_id: 6, status: 'interested' }) };
    const bars = friendBars([trip, onMine, interested], [whole], weekOf('2026-09-10'));
    expect(bars).toHaveLength(1);
    const [bar] = bars;
    expect(bar).toMatchObject({ from: '2026-09-11', to: '2026-09-13', opens: true, closes: true });
    if (!bar) throw new Error('no bar');
    expect(friendBarLabel(bar)).toBe('Sam · Archery · Piedmont NWR · their days Sep 11–13');
    expect(friendBarAccessibleName(bar)).toBe(
      'Join Sam’s trip: Deer · Archery at Piedmont NWR, Friday, Sep 11 to Sunday, Sep 13',
    );
  });

  it("leaves 'Not Specified' out of a bar's List link", () => {
    const dove = huntMark({
      public_land_id: null,
      animal: 'Dove',
      weapon_type: 'Not Specified',
      location_name: 'Zone A',
    });
    const [bar] = myBars([dove], 2026, undefined, weekOf('2026-09-14'));
    if (!bar) throw new Error('no bar');
    const link = myBarLink(bar);
    expect(link.kind === 'list' ? link.search : null).not.toHaveProperty('weapon');
  });
});
