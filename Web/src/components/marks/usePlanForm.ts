import { useMemo, useState } from 'react';
import { samePageUser } from '../../api/pageUser';
import { goingDays, overlapHunt, overlaps, overlapText } from '../../calendar/conflicts';
import { daysOf, MAX_DAY_RANGES, rangesOf, wholeHunt, type DayRange } from '../../marks/days';
import { markDays, type HuntMark, type HuntMarkDto, type MarkableHunt } from '../../marks/marks';
import { useMyMarks, useSetMarks } from '../../marks/useMarks';

/** The status choice: Going, Interested, Ignore, or no mark. */
export type PlanChoice = HuntMark | 'none';

export interface PlanFormInput {
  /** The hunt (a cluster's first; they share their dates). */
  readonly hunt: MarkableHunt;
  /** Every hunt the plan is for (a cluster card's); default just `hunt`. */
  readonly hunts?: readonly MarkableHunt[] | undefined;
  /** The current mark (a cluster's shared one); null when unmarked or marked differently. */
  readonly mark: Pick<HuntMarkDto, 'status' | 'days'> | null;
  /** Days to start with instead of the mark's (joining a friend's hunt, the small calendar's choice). */
  readonly initialDays?: readonly DayRange[] | null | undefined;
  /** The mark to start with instead of the current one. */
  readonly initialStatus?: HuntMark | undefined;
}

export interface PlanForm {
  readonly list: readonly MarkableHunt[];
  readonly choice: PlanChoice;
  readonly setChoice: (choice: PlanChoice) => void;
  /** The picked days (ISO, sorted); none picked is the whole hunt. */
  readonly picked: readonly string[];
  readonly setPicked: (days: readonly string[]) => void;
  readonly start: string | null;
  readonly end: string | null;
  /** Whether the hunt has both dates (days can be picked). */
  readonly dated: boolean;
  /** Whether the choice keeps days (Going or Interested on a dated hunt). */
  readonly withDays: boolean;
  /** Every day of the hunt (empty when undated). */
  readonly whole: readonly string[];
  /** More runs of days than a mark holds. */
  readonly tooMany: boolean;
  /** What a day is booked for on another Going hunt ("Going: Allatoona WMA · Deer · Archery"); null if free. */
  readonly bookedOn: (day: string) => string | null;
  readonly anyBooked: boolean;
  /** The overlap with other Going hunts, in words; null for none. */
  readonly warning: string | null;
  /** The days as a request for the full sheet: every day of the hunt when none (or all) are picked. */
  readonly handOff: () => { readonly initialDays: readonly DayRange[] | null; readonly initialStatus?: HuntMark };
  readonly saving: boolean;
  /**
   * Saves the mark and days; `then` (invites) runs after a good save. Resolves to whether all of it
   * saved. A failed mark write puts the old mark back and says so (`useSetMarks`). Once someone else is signed in, `then`
   * doesn't start: each step asks whose page it is anew, so it would go out in the next user's name.
   */
  readonly save: (then?: () => Promise<boolean>) => Promise<boolean>;
}

/**
 * A plan's state and saving, shared by the plan sheet and the calendar's small calendar: the choice,
 * the days (nothing outside the hunt), the days booked on another Going hunt, the overlap warning, the
 * limit on runs of days, and the save. Both surfaces follow the same rules.
 */
export function usePlanForm({ hunt, hunts, mark, initialDays, initialStatus }: PlanFormInput): PlanForm {
  const list = useMemo(() => hunts ?? [hunt], [hunts, hunt]);
  const setMarks = useSetMarks();
  const { marks } = useMyMarks();
  const [choice, setChoice] = useState<PlanChoice>(initialStatus ?? mark?.status ?? 'going');
  const [picked, setPickedState] = useState<readonly string[]>(() => daysOf(initialDays ?? markDays(mark) ?? []));
  const [saving, setSaving] = useState(false);

  const start = hunt.start_date;
  const end = hunt.end_date;
  const dated = start !== null && end !== null;
  const withDays = (choice === 'going' || choice === 'interested') && dated;
  const ranges = rangesOf(picked);
  const whole = useMemo(() => (start !== null && end !== null ? wholeHunt(start, end) : []), [start, end]);
  const tooMany = ranges.length > MAX_DAY_RANGES;

  const exclude = useMemo(() => new Set(list.map((h) => h.id)), [list]);
  const booked = useMemo(() => goingDays(marks, exclude), [marks, exclude]);
  const shared = choice === 'going' && dated ? overlaps(marks, exclude, picked.length > 0 ? picked : whole) : [];

  return {
    list,
    choice,
    setChoice,
    picked,
    setPicked: (days) => {
      setPickedState([...days].sort());
    },
    start,
    end,
    dated,
    withDays,
    whole,
    tooMany,
    bookedOn: (day) => {
      const on = booked.get(day);
      return on ? `Going: ${on.map(overlapHunt).join(', ')}` : null;
    },
    anyBooked: booked.size > 0,
    warning: overlapText(shared),
    handOff: () => {
      // "Whole hunt" is every day, never null: the sheet would read null as the mark's saved days.
      const days = picked.length === 0 ? whole : picked;
      return {
        initialDays: dated ? rangesOf(days) : null,
        ...(choice === 'none' ? {} : { initialStatus: choice }),
      };
    },
    saving,
    save: async (then) => {
      setSaving(true);
      const stillTheirs = samePageUser();
      const status = choice === 'none' ? null : choice;
      // Nothing picked, or every day, is the whole hunt.
      const days = picked.length === 0 || picked.length === whole.length ? null : ranges;
      const ok = (await setMarks(list, status, withDays ? days : undefined)) && stillTheirs();
      const done = ok && then ? await then() : ok;
      setSaving(false);
      return done;
    },
  };
}
