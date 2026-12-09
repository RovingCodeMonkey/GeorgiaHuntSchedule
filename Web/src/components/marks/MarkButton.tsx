import { Button, Menu, VisuallyHidden } from '@mantine/core';
import {
  IconBookmark,
  IconCalendarEvent,
  IconCheck,
  IconCircleCheck,
  IconStar,
  IconUserPlus,
} from '@tabler/icons-react';
import { lazy, Suspense, useState, type JSX } from 'react';
import type { HuntDto } from '../../api/client';
import { daysSummary, SUMMARY_RUNS } from '../../marks/days';
import { MARK_LABELS, markDays, markLabel, markTarget, type HuntMark, type HuntMarkDto } from '../../marks/marks';
import { useSetMark } from '../../marks/useMarks';

const MarkDaysModal = lazy(() => import('./MarkDaysModal'));
const InviteFriendsModal = lazy(() => import('./InviteFriendsModal'));

const CHOICES: readonly { readonly value: HuntMark | null; readonly label: string }[] = [
  { value: 'interested', label: MARK_LABELS.interested },
  { value: 'going', label: MARK_LABELS.going },
  { value: null, label: 'Not marked' },
];

const NO_ICON = <span style={{ width: 14, display: 'inline-block' }} />;

/**
 * The signed-in user's mark on one hunt: "Mark" when unmarked, else a text badge (Interested,
 * Going, with the days when set) that opens the same menu. A dated hunt's mark can cover some of
 * its days ("Set my days…"); a Going one can invite friends ("Invite friends…"). Only rendered for
 * signed-in users.
 */
export function MarkButton({ hunt, mark }: { readonly hunt: HuntDto; readonly mark: HuntMarkDto | null }): JSX.Element {
  const setMark = useSetMark();
  const [dialog, setDialog] = useState<'days' | 'invite' | null>(null);
  const close = (): void => {
    setDialog(null);
  };
  const status = mark?.status ?? null;
  const days = markDays(mark);
  const dated = hunt.start_date !== null && hunt.end_date !== null;
  const target = markTarget(hunt);
  const label = mark ? markLabel(mark) : 'Mark';
  const icon =
    status === 'going' ? (
      <IconCircleCheck size={14} />
    ) : status === 'interested' ? (
      <IconStar size={14} />
    ) : (
      <IconBookmark size={14} />
    );
  return (
    <>
      <Menu position="bottom-end" shadow="md" withinPortal>
        <Menu.Target>
          <Button
            size="compact-xs"
            variant={status === 'going' ? 'filled' : status === 'interested' ? 'light' : 'subtle'}
            color={status === null ? 'gray' : status === 'going' ? 'green' : undefined}
            leftSection={icon}
            aria-label={mark ? `${label}: ${target}` : `Mark ${target}`}
            style={{ flexShrink: 0 }}
          >
            {label}
          </Button>
        </Menu.Target>
        <Menu.Dropdown>
          {CHOICES.map((choice) => {
            const current = choice.value === status;
            return (
              <Menu.Item
                key={choice.label}
                leftSection={current ? <IconCheck size={14} /> : NO_ICON}
                onClick={() => {
                  if (!current) void setMark(hunt, choice.value);
                }}
              >
                {choice.label}
                {current && <VisuallyHidden> (current)</VisuallyHidden>}
              </Menu.Item>
            );
          })}
          {mark && dated && (
            <>
              <Menu.Divider />
              {days && <Menu.Label>Your days: {daysSummary(days, SUMMARY_RUNS)}</Menu.Label>}
              <Menu.Item
                leftSection={<IconCalendarEvent size={14} />}
                onClick={() => {
                  setDialog('days');
                }}
              >
                {days ? 'Change my days…' : 'Set my days…'}
              </Menu.Item>
              {days && (
                <Menu.Item
                  leftSection={NO_ICON}
                  onClick={() => {
                    void setMark(hunt, mark.status, null);
                  }}
                >
                  Whole hunt
                </Menu.Item>
              )}
            </>
          )}
          {status === 'going' && (
            <>
              <Menu.Divider />
              <Menu.Item
                leftSection={<IconUserPlus size={14} />}
                onClick={() => {
                  setDialog('invite');
                }}
              >
                Invite friends…
              </Menu.Item>
            </>
          )}
        </Menu.Dropdown>
      </Menu>
      {mark && dialog === 'days' && (
        <Suspense fallback={null}>
          <MarkDaysModal hunt={hunt} mark={mark} opened onClose={close} />
        </Suspense>
      )}
      {mark && dialog === 'invite' && (
        <Suspense fallback={null}>
          <InviteFriendsModal hunt={hunt} mark={mark} onClose={close} />
        </Suspense>
      )}
    </>
  );
}
