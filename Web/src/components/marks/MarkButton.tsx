import { Group } from '@mantine/core';
import { lazy, Suspense, useState, type JSX } from 'react';
import type { HuntDto } from '../../api/client';
import { markTarget, type HuntMarkDto } from '../../marks/marks';
import { useSetMark } from '../../marks/useMarks';
import { PlanButton, ShortlistToggle } from './MarkControls';

const PlanHuntModal = lazy(() => import('./PlanHuntModal'));

/**
 * The signed-in user's mark on one hunt, as two buttons: a star that adds the hunt to the
 * Interested shortlist (or takes it off) in one tap, and "Plan" (or the mark: "Going · Oct 3–6",
 * "Ignored") that opens the plan sheet: mark, days and friends in one step. A Going or Ignored hunt
 * shows no star: its mark is more than a shortlist. Only rendered for signed-in users.
 */
export function MarkButton({ hunt, mark }: { readonly hunt: HuntDto; readonly mark: HuntMarkDto | null }): JSX.Element {
  const setMark = useSetMark();
  const [open, setOpen] = useState(false);
  const status = mark?.status ?? null;
  const target = markTarget(hunt);
  return (
    <Group gap={4} wrap="nowrap" style={{ flexShrink: 0 }}>
      {(status === null || status === 'interested') && (
        <ShortlistToggle
          on={status === 'interested'}
          target={target}
          onToggle={() => {
            // Off the shortlist clears the mark; on keeps no days (the whole hunt) until planned.
            void setMark(hunt, status === 'interested' ? null : 'interested');
          }}
        />
      )}
      <PlanButton
        status={status}
        mark={mark}
        target={target}
        onClick={() => {
          setOpen(true);
        }}
      />
      {open && (
        <Suspense fallback={null}>
          <PlanHuntModal
            hunt={hunt}
            mark={mark}
            onClose={() => {
              setOpen(false);
            }}
          />
        </Suspense>
      )}
    </Group>
  );
}
