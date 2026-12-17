import { useCallback, useState } from 'react';
import type { DayRange } from '../../marks/days';
import type { HuntMark, HuntMarkDto, MarkableHunt } from '../../marks/marks';

/** What to plan: a hunt (rebuilt from a mark or a friend's trip), its mark, and what to start with. */
export interface PlanRequest {
  readonly hunt: MarkableHunt;
  readonly mark: Pick<HuntMarkDto, 'status' | 'days'> | null;
  /** A friend's days, when joining their trip. */
  readonly initialDays?: readonly DayRange[] | null;
  /** Going, for "Pick days & go" and "Join". */
  readonly initialStatus?: HuntMark;
}

/** The calendar's plan sheet: `open` shows it for a request, `close` hides it (render `PlanSheet`). */
export function usePlanSheet(): {
  readonly request: PlanRequest | null;
  readonly open: (request: PlanRequest) => void;
  readonly close: () => void;
} {
  const [request, setRequest] = useState<PlanRequest | null>(null);
  const open = useCallback((next: PlanRequest) => {
    setRequest(next);
  }, []);
  const close = useCallback(() => {
    setRequest(null);
  }, []);
  return { request, open, close };
}
