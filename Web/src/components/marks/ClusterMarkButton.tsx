import { Button, Menu, VisuallyHidden } from '@mantine/core';
import { IconBookmark, IconCalendarEvent, IconCheck, IconCircleCheck, IconStar, IconStars } from '@tabler/icons-react';
import { lazy, Suspense, useState, type JSX } from 'react';
import type { HuntDto } from '../../api/client';
import { MARK_LABELS, markDays, markLabel, type HuntMark } from '../../marks/marks';
import { useMarkLookup, useSetMarks } from '../../marks/useMarks';
import { sharedStatus } from '../../search/clusters';
import { dateRangeLabel } from '../../search/format';

const MarkDaysModal = lazy(() => import('./MarkDaysModal'));

const CHOICES: readonly { readonly value: HuntMark | null; readonly label: string }[] = [
  { value: 'interested', label: MARK_LABELS.interested },
  { value: 'going', label: MARK_LABELS.going },
  { value: null, label: 'Not marked' },
];

const NO_ICON = <span style={{ width: 14, display: 'inline-block' }} />;

/**
 * The signed-in user's mark on a cluster card: a choice marks every hunt in it alike. "Mixed" when
 * its hunts are marked differently (each species' own button, in Details, still sets one). Days
 * apply to all; inviting friends stays per species, since an invite is about one hunt.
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
  const [daysOpen, setDaysOpen] = useState(false);
  const first = hunts[0];
  const marks = hunts.map((h) => markOf(h.id));
  const status = sharedStatus(marks.map((m) => m?.status ?? null));
  const firstMark = marks[0] ?? null;
  // The days every hunt's mark covers, when they agree (else the dialog starts empty).
  const days =
    firstMark && marks.every((m) => m !== null && m.from === firstMark.from && m.to === firstMark.to)
      ? firstMark
      : null;
  const dated = first.start_date !== null && first.end_date !== null;
  const target = `${first.location_name}, ${title}, ${dateRangeLabel(first.start_date, first.end_date) ?? 'dates not published'}`;
  const label =
    status === 'mixed' ? 'Mixed' : status === null ? 'Mark' : markLabel(days ?? { status, from: null, to: null });
  const icon =
    status === 'going' ? (
      <IconCircleCheck size={14} />
    ) : status === 'interested' ? (
      <IconStar size={14} />
    ) : status === 'mixed' ? (
      <IconStars size={14} />
    ) : (
      <IconBookmark size={14} />
    );
  return (
    <>
      <Menu position="bottom-end" shadow="md" withinPortal>
        <Menu.Target>
          <Button
            size="compact-xs"
            variant={status === 'going' ? 'filled' : status === null ? 'subtle' : 'light'}
            color={status === null || status === 'mixed' ? 'gray' : status === 'going' ? 'green' : undefined}
            leftSection={icon}
            aria-label={
              status === 'mixed'
                ? `Marked differently: ${target}`
                : status === null
                  ? `Mark all of ${target}`
                  : `${label}: ${target}`
            }
            style={{ flexShrink: 0 }}
          >
            {label}
          </Button>
        </Menu.Target>
        <Menu.Dropdown>
          <Menu.Label>All {String(hunts.length)} hunts</Menu.Label>
          {CHOICES.map((choice) => {
            const current = choice.value === status;
            return (
              <Menu.Item
                key={choice.label}
                leftSection={current ? <IconCheck size={14} /> : NO_ICON}
                onClick={() => {
                  if (!current) void setMarks(hunts, choice.value);
                }}
              >
                {choice.label}
                {current && <VisuallyHidden> (current)</VisuallyHidden>}
              </Menu.Item>
            );
          })}
          {status !== null && status !== 'mixed' && dated && (
            <>
              <Menu.Divider />
              <Menu.Item
                leftSection={<IconCalendarEvent size={14} />}
                onClick={() => {
                  setDaysOpen(true);
                }}
              >
                {days && markDays(days) ? 'Change my days…' : 'Set my days…'}
              </Menu.Item>
            </>
          )}
        </Menu.Dropdown>
      </Menu>
      {daysOpen && status !== null && status !== 'mixed' && (
        <Suspense fallback={null}>
          <MarkDaysModal
            hunt={first}
            hunts={hunts}
            title={title}
            mark={days ?? { status, from: null, to: null }}
            opened
            onClose={() => {
              setDaysOpen(false);
            }}
          />
        </Suspense>
      )}
    </>
  );
}
