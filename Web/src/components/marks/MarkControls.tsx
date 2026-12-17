import { ActionIcon, Button, Tooltip } from '@mantine/core';
import { IconStar, IconStarFilled } from '@tabler/icons-react';
import type { JSX } from 'react';
import type { HuntMarkDto } from '../../marks/marks';
import { markButtonLook, markIcon, planLabel, type MarkStatus } from './markLook';

/**
 * The star: one tap puts the hunt on the Interested shortlist, another takes it off. A toggle
 * (`aria-pressed`), named for what it is about.
 */
export function ShortlistToggle({
  on,
  target,
  onToggle,
}: {
  readonly on: boolean;
  readonly target: string;
  readonly onToggle: () => void;
}): JSX.Element {
  const tip = on ? 'Interested (tap to take off your shortlist)' : 'Add to your shortlist (Interested)';
  return (
    <Tooltip label={tip} withinPortal>
      <ActionIcon
        size="md"
        variant={on ? 'light' : 'subtle'}
        color={on ? undefined : 'gray'}
        aria-pressed={on}
        aria-label={`Interested: ${target}`}
        onClick={onToggle}
      >
        {on ? <IconStarFilled size={16} /> : <IconStar size={16} />}
      </ActionIcon>
    </Tooltip>
  );
}

/** The button that opens the plan sheet, showing the mark. */
export function PlanButton({
  status,
  mark,
  target,
  onClick,
}: {
  readonly status: MarkStatus;
  readonly mark: Pick<HuntMarkDto, 'status' | 'days'> | null;
  /** What it is about, for screen readers ("Allatoona WMA, Deer · Archery, Sep 12 – Oct 16"). */
  readonly target: string;
  readonly onClick: () => void;
}): JSX.Element {
  const label = planLabel(status, mark);
  const name =
    status === 'mixed' ? `Marked differently: ${target}` : label === 'Plan' ? `Plan ${target}` : `${label}: ${target}`;
  return (
    <Button
      size="compact-xs"
      {...markButtonLook(status)}
      leftSection={markIcon(status === 'interested' && label === 'Plan' ? null : status)}
      aria-label={name}
      aria-haspopup="dialog"
      style={{ flexShrink: 0 }}
      onClick={onClick}
    >
      {label}
    </Button>
  );
}
