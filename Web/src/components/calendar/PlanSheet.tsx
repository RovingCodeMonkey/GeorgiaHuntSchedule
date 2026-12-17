import { lazy, Suspense, type JSX } from 'react';
import type { PlanRequest } from './usePlanSheet';

const PlanHuntModal = lazy(() => import('../marks/PlanHuntModal'));

/**
 * The plan sheet, opened from the calendar (a friend's trip to join, a clash to fix, a shortlisted
 * hunt to go on). Loaded only when first opened.
 */
export function PlanSheet({
  request,
  onClose,
}: {
  readonly request: PlanRequest | null;
  readonly onClose: () => void;
}): JSX.Element | null {
  if (!request) return null;
  return (
    <Suspense fallback={null}>
      <PlanHuntModal
        // A new request starts a new sheet (its days and choice are its own).
        key={`${String(request.hunt.id)}|${JSON.stringify(request.initialDays ?? null)}|${request.initialStatus ?? ''}`}
        hunt={request.hunt}
        mark={request.mark}
        initialDays={request.initialDays}
        initialStatus={request.initialStatus}
        onClose={onClose}
      />
    </Suspense>
  );
}
