import { Group } from '@mantine/core';
import { lazy, Suspense, useState, type JSX } from 'react';
import type { HuntDto } from '../../api/client';
import { sameDays } from '../../marks/days';
import { useMarkLookup, useSetMarks } from '../../marks/useMarks';
import { sharedStatus } from '../../search/clusters';
import { dateRangeLabel } from '../../search/format';
import { PlanButton, ShortlistToggle } from './MarkControls';

const PlanHuntModal = lazy(() => import('./PlanHuntModal'));

/**
 * The signed-in user's mark on a cluster card, as the star and plan buttons of `MarkButton`: each
 * marks every hunt in it alike. "Mixed" when its hunts are marked differently (each species' own
 * buttons, in Details, still set one). The sheet's days apply to all; inviting friends stays per
 * species, since an invite is about one hunt.
 */
export function ClusterMarkButton({
  hunts,
  title,
}: {
  readonly hunts: readonly [HuntDto, ...HuntDto[]];
  readonly title: string;
}): JSX.Element {
  const setMarks = useSetMarks();
  const { markOf } = useMarkLookup();
  const [open, setOpen] = useState(false);
  const first = hunts[0];
  const marks = hunts.map((h) => markOf(h.id));
  const status = sharedStatus(marks.map((m) => m?.status ?? null));
  const firstMark = marks[0] ?? null;
  // The mark every hunt shares, days included, when they agree (else the sheet starts afresh).
  const shared =
    status !== null &&
    status !== 'mixed' &&
    firstMark &&
    marks.every((m) => m !== null && sameDays(m.days, firstMark.days))
      ? firstMark
      : null;
  const target = `${first.location_name}, ${title}, ${dateRangeLabel(first.start_date, first.end_date) ?? 'dates not published'}`;
  return (
    <Group gap={4} wrap="nowrap" style={{ flexShrink: 0 }}>
      {(status === null || status === 'interested' || status === 'mixed') && (
        <ShortlistToggle
          on={status === 'interested'}
          target={`all of ${target}`}
          onToggle={() => {
            void setMarks(hunts, status === 'interested' ? null : 'interested');
          }}
        />
      )}
      <PlanButton
        status={status}
        mark={shared ?? (status !== null && status !== 'mixed' ? { status, days: null } : null)}
        target={status === null ? `all of ${target}` : target}
        onClick={() => {
          setOpen(true);
        }}
      />
      {open && (
        <Suspense fallback={null}>
          <PlanHuntModal
            hunt={first}
            hunts={hunts}
            title={title}
            mark={shared ?? (status !== null && status !== 'mixed' ? { status, days: null } : null)}
            onClose={() => {
              setOpen(false);
            }}
          />
        </Suspense>
      )}
    </Group>
  );
}
