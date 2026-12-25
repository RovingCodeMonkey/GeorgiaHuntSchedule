import { describe, expect, it } from 'vitest';
import type { QuickFilterDto } from '../../src/api/client';
import {
  activeQuickFilter,
  clearQuickFilterSearch,
  quickFilterBody,
  quickFilterSearch,
  shownQuickFilters,
  type QuickFilterEntry,
} from '../../src/search/quickFilters';
import { toApiBody } from '../../src/search/request';
import type { SearchState } from '../../src/search/schema';

const deer: QuickFilterEntry = { key: 'deer', label: 'Deer', animal: 'Deer', group: null, icon: 'deer' };
const bear: QuickFilterEntry = { key: 'bear', label: 'Bear', animal: 'Bear', group: null, icon: 'bear' };
const turkey: QuickFilterEntry = { key: 'turkey', label: 'Turkey', animal: 'Turkey', group: null, icon: 'turkey' };
const small: QuickFilterEntry = {
  key: 'small-game',
  label: 'Small game',
  animal: null,
  group: 'small-game',
  icon: 'squirrel',
};
const entries = [deer, bear, turkey, small];

const busy: SearchState = {
  scope: 'statewide',
  season: 2025,
  location_type: ['WMA'],
  location_name: ['Allatoona WMA'],
  public_land: [3],
  county: ['Cobb'],
  animal: ['Deer'],
  animal_group: ['big-game'],
  weapon: ['Archery'],
  specification: ['Bonus'],
  specialty: ['Quota'],
  rut: ['peak'],
  when: 'dates',
  start_date: '2026-10-01',
  end_date: '2026-10-05',
  include_undated: true,
  radius_miles: 25,
  sort: ['distance'],
  page: 3,
  page_size: 50,
  near: '33.75,-84.39',
  view: 'map',
};

describe('quickFilterSearch', () => {
  it('starts fresh: only the view is kept, then the animal and Open soon', () => {
    expect(quickFilterSearch(bear, busy)).toEqual({ view: 'map', animal: ['Bear'], when: 'soon' });
  });

  it('sets a group as animal_group', () => {
    expect(quickFilterSearch(small, {})).toEqual({ animal_group: ['small-game'], when: 'soon' });
  });

  it("keeps the calendar's week, events and My hunts choices with the calendar view only", () => {
    const calendar: SearchState = {
      view: 'calendar',
      on: '2026-12-10',
      events: 'open',
      cal: 'mine',
      period: 'month',
      mine: 'going',
    };
    expect(quickFilterSearch(deer, calendar)).toEqual({ ...calendar, animal: ['Deer'], when: 'soon' });
    expect(quickFilterSearch(deer, { ...calendar, view: 'list' })).toEqual({
      view: 'list',
      animal: ['Deer'],
      when: 'soon',
    });
  });

  it('clears an active quick filter while preserving view and non-quick fields', () => {
    expect(clearQuickFilterSearch({ view: 'list', animal: ['Deer'], when: 'soon', radius_miles: 25, page: 3 })).toEqual(
      {
        view: 'list',
        radius_miles: 25,
      },
    );
    expect(clearQuickFilterSearch({ animal_group: ['small-game'], when: 'soon' })).toEqual({});
  });
});

describe('activeQuickFilter', () => {
  it('matches the URL a button opens, also with other filters added since', () => {
    expect(activeQuickFilter(quickFilterSearch(bear, {}), entries)).toBe(bear);
    expect(activeQuickFilter(quickFilterSearch(small, {}), entries)).toBe(small);
    expect(activeQuickFilter({ ...quickFilterSearch(deer, {}), weapon: ['Archery'] }, entries)).toBe(deer);
  });

  it('needs exactly one animal or one group, Open soon and the public side', () => {
    expect(activeQuickFilter({ animal: ['Deer', 'Bear'], when: 'soon' }, entries)).toBeNull();
    expect(activeQuickFilter({ animal: ['Deer'], animal_group: ['small-game'], when: 'soon' }, entries)).toBeNull();
    expect(activeQuickFilter({ animal: ['Deer'], when: 'now' }, entries)).toBeNull();
    expect(activeQuickFilter({ animal: ['Deer'] }, entries)).toBeNull();
    expect(activeQuickFilter({ animal: ['Deer'], when: 'soon', scope: 'statewide' }, entries)).toBeNull();
    expect(activeQuickFilter({ animal: ['Coyote'], when: 'soon' }, entries)).toBeNull();
  });
});

describe('while no season is open', () => {
  it('searches any time, and is pressed on that', () => {
    const search = quickFilterSearch(deer, { view: 'list' }, 'ended');
    expect(search).toEqual({ view: 'list', animal: ['Deer'], when: 'any' });
    expect(activeQuickFilter(search, entries, 'ended')).toBe(deer);
    // Any time is the default then.
    expect(activeQuickFilter({ animal: ['Deer'] }, entries, 'before')).toBe(deer);
    expect(activeQuickFilter({ animal: ['Deer'], when: 'soon' }, entries, 'ended')).toBeNull();
    expect(activeQuickFilter({ animal: ['Deer'], start_date: '2026-10-01' }, entries, 'ended')).toBeNull();
    expect(activeQuickFilter({ animal: ['Deer'], when: 'any', season: 2024 }, entries, 'ended')).toBeNull();
    expect(clearQuickFilterSearch(search, 'ended')).toEqual({ view: 'list' });
  });

  it('counts the whole year', () => {
    const body = quickFilterBody('2027-07-15', 2026, undefined, 'ended');
    expect(body).toEqual({ scope: 'public', season: ['2026'], hide_specialty: true });
  });
});

describe('quickFilterBody', () => {
  it("is the Bear button's search body without the animal and sort", () => {
    const ctx = { season: 2026, location: null, today: '2026-12-08', isLatestSeason: true };
    const { animal: _animal, sort: _sort, ...bearBody } = toApiBody(quickFilterSearch(bear, {}), ctx, false);
    expect(quickFilterBody('2026-12-08', 2026, undefined)).toEqual(bearBody);
    expect(bearBody).toEqual({
      scope: 'public',
      season: ['2026'],
      hide_specialty: true,
      start_date: '2026-12-08',
      end_date: '2026-12-22',
    });
  });

  it('carries the "My marks" choice', () => {
    expect(quickFilterBody('2026-12-08', 2026, ['going']).marks).toEqual(['going']);
  });
});

describe('shownQuickFilters', () => {
  const counts = (n: Record<string, number>): QuickFilterDto[] =>
    entries.map((e) => ({ ...e, hunt_count: n[e.key] ?? 0 }));

  it('drops entries that find nothing, in order', () => {
    expect(shownQuickFilters(entries, counts({ deer: 4, 'small-game': 2 }), null)).toEqual([deer, small]);
  });

  it('keeps the pressed one whatever its count', () => {
    expect(shownQuickFilters(entries, counts({ deer: 4 }), turkey)).toEqual([deer, turkey]);
  });

  it('shows every entry without counts', () => {
    expect(shownQuickFilters(entries, null, null)).toEqual(entries);
  });
});
