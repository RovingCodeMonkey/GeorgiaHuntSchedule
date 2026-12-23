import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { monthTitle, rangeTitle } from '../calendar/window';
import { calendarOwnPeriod, type SearchState } from '../search/schema';

/**
 * The calendar search a List was opened from (a bar or one of its area lines), so the List can offer
 * "Back to calendar" to the same week, events and filters. Per tab (sessionStorage): it survives a
 * reload, never goes in the URL, and a new tab starts without one.
 */
interface CalendarReturnState {
  readonly search: SearchState | null;
  readonly set: (search: SearchState) => void;
  readonly clear: () => void;
}

export const useCalendarReturn = create<CalendarReturnState>()(
  persist(
    (set) => ({
      search: null,
      set: (search) => {
        set({ search });
      },
      clear: () => {
        set({ search: null });
      },
    }),
    {
      name: 'ga-hunts-calendar-return',
      storage: createJSONStorage(() => sessionStorage),
      partialize: (s) => ({ search: s.search }),
    },
  ),
);

/** Forget the saved calendar (outside React: "Clear all", a quick filter, a side switch). */
export function clearCalendarReturn(): void {
  useCalendarReturn.getState().clear();
}

/**
 * The button's words: "Back to calendar · Sep 7 – 13, 2026" (the saved week, else this week); from My
 * hunts "Back to My hunts · September 2026" (a month, the tab's own zoom) or "· Sep 7 – 13, 2026" by
 * week; from Availability "Back to Availability · December 2026".
 */
export function returnLabel(saved: Pick<SearchState, 'on' | 'cal' | 'period'>, today: string): string {
  const on = saved.on ?? today;
  const period = saved.period ?? calendarOwnPeriod(saved.cal);
  const name = saved.cal === 'mine' ? 'My hunts' : saved.cal === 'availability' ? 'Availability' : 'calendar';
  return `Back to ${name} · ${period === 'month' ? monthTitle(on) : rangeTitle(on)}`;
}
