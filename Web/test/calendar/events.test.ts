import { describe, expect, it } from 'vitest';
import {
  eventPlace,
  eventsByDay,
  eventSearch,
  eventTitle,
  splitShown,
  toCalendarBody,
} from '../../src/calendar/events';
import { calendarEvent } from '../msw/calendar';

describe('calendar events', () => {
  it("asks for the search's filters over the days shown, without its dates, sort or paging", () => {
    expect(
      toCalendarBody(
        {
          scope: 'public',
          season: ['2026'],
          animal: ['Deer'],
          start_date: '2026-09-10',
          end_date: '2026-09-10',
          include_undated: true,
          sort: ['start_date'],
          limit: 25,
          offset: 25,
        },
        { from: '2026-09-06', to: '2026-09-12' },
      ),
    ).toEqual({ scope: 'public', season: ['2026'], animal: ['Deer'], from: '2026-09-06', to: '2026-09-12' });
  });

  it('groups events by day, keeping the order, optionally one kind only', () => {
    const events = [
      calendarEvent(),
      calendarEvent({ kind: 'close', animal: 'Bear' }),
      calendarEvent({ date: '2026-09-13', animal: 'Turkey' }),
    ];
    const both = eventsByDay(events, undefined);
    expect([...both.keys()]).toEqual(['2026-09-12', '2026-09-13']);
    expect(both.get('2026-09-12')?.map((e) => e.animal)).toEqual(['Deer', 'Bear']);
    expect(
      eventsByDay(events, 'close')
        .get('2026-09-12')
        ?.map((e) => e.animal),
    ).toEqual(['Bear']);
    expect(eventsByDay(events, 'close').has('2026-09-13')).toBe(false);
  });

  it('shows up to four lines a cell, the last one "+N more" when there are more', () => {
    expect(splitShown([1, 2, 3, 4])).toEqual({ shown: [1, 2, 3, 4], more: 0 });
    expect(splitShown([1, 2, 3, 4, 5, 6])).toEqual({ shown: [1, 2, 3], more: 3 });
  });

  it('labels a group and where it is', () => {
    expect(eventTitle(calendarEvent())).toBe('Deer · Archery');
    expect(eventTitle(calendarEvent({ animal: 'Dove', weapon_type: 'Not Specified' }))).toBe('Dove');
    expect(eventPlace(calendarEvent())).toBe('at 138 areas');
    expect(eventPlace(calendarEvent({ areas: 2, names: ['Allatoona WMA', 'Pine Log WMA'] }))).toBe(
      'Allatoona WMA, Pine Log WMA',
    );
  });

  it('links a group to its hunts on that day in the List view', () => {
    expect(eventSearch(calendarEvent())).toEqual({
      view: 'list',
      when: 'dates',
      start_date: '2026-09-12',
      end_date: '2026-09-12',
      animal: ['Deer'],
      animal_group: undefined,
      weapon: ['Archery'],
    });
    expect(eventSearch(calendarEvent({ names: ['Allatoona WMA'] })).location_name).toEqual(['Allatoona WMA']);
  });

  it('links a group row to the group’s hunts', () => {
    const event = calendarEvent({
      animal: 'Small game',
      group: 'small-game',
      animals: ['Squirrel', 'Rabbit'],
      weapon_type: 'Small Game Weapons',
    });
    expect(eventSearch(event)).toMatchObject({ animal: undefined, animal_group: ['small-game'] });
    expect(eventTitle(event)).toBe('Small game · Small Game Weapons');
  });
});
