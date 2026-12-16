import type { ButtonProps } from '@mantine/core';
import { IconCalendarPlus, IconCircleCheck, IconEyeOff, IconStar, IconStars } from '@tabler/icons-react';
import type { JSX } from 'react';
import { markLabel, MARK_LABELS, type HuntMark, type HuntMarkDto } from '../../marks/marks';

/** A hunt's mark as a button shows it (`mixed`: a cluster's hunts marked differently). */
export type MarkStatus = HuntMark | null | 'mixed';

/** The plan button's icon for a mark. */
export function markIcon(status: MarkStatus): JSX.Element {
  switch (status) {
    case 'going':
      return <IconCircleCheck size={14} />;
    case 'interested':
      return <IconStar size={14} />;
    case 'ignored':
      return <IconEyeOff size={14} />;
    case 'mixed':
      return <IconStars size={14} />;
    case null:
      return <IconCalendarPlus size={14} />;
  }
}

/** Going stands out (filled green), Interested is the accent, Ignored and Mixed stay quiet (gray). */
export function markButtonLook(status: MarkStatus): Pick<ButtonProps, 'variant' | 'color'> {
  switch (status) {
    case 'going':
      return { variant: 'filled', color: 'green' };
    case 'interested':
      return { variant: 'light' };
    case 'ignored':
    case 'mixed':
      return { variant: 'light', color: 'gray' };
    case null:
      return { variant: 'subtle', color: 'gray' };
  }
}

/**
 * The plan button's text: "Plan" for no mark (or Interested for the whole hunt, which its star
 * already shows), else the mark ("Going · Oct 3–6", "Interested · 9 days", "Ignored", "Mixed").
 */
export function planLabel(status: MarkStatus, mark: Pick<HuntMarkDto, 'status' | 'days'> | null): string {
  if (status === 'mixed') return 'Mixed';
  if (status === null) return 'Plan';
  const label = markLabel(mark ?? { status, days: null });
  return label === MARK_LABELS.interested ? 'Plan' : label;
}
