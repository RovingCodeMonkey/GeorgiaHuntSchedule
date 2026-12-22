import { create } from 'zustand';

/**
 * The All hunts bars opened in place, by `spanKey` (animal, weapon, days and ends, so a bar's key is
 * unique within its week and a new week starts with its bars closed). In memory only: the browser's
 * Back from an area page finds them still open, a reload starts with every bar closed, and nothing goes
 * in the URL or storage.
 */
interface CalendarOpenState {
  readonly open: ReadonlySet<string>;
  readonly toggle: (key: string) => void;
}

export const useCalendarOpen = create<CalendarOpenState>()((set) => ({
  open: new Set(),
  toggle: (key) => {
    set(({ open }) => {
      const next = new Set(open);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return { open: next };
    });
  },
}));

/** Close every bar (tests, a new user). */
export function resetCalendarOpen(): void {
  useCalendarOpen.setState({ open: new Set() });
}
