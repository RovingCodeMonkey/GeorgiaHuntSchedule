import type { ButtonProps } from '@mantine/core';
import { IconBookmark, IconCircleCheck, IconEyeOff, IconStar, IconStars } from '@tabler/icons-react';
import type { JSX } from 'react';
import { MARK_LABELS, type HuntMark } from '../../marks/marks';

/** The mark menu's choices, in order (a hunt card's and a cluster card's). */
export const MARK_CHOICES: readonly { readonly value: HuntMark | null; readonly label: string }[] = [
  { value: 'interested', label: MARK_LABELS.interested },
  { value: 'going', label: MARK_LABELS.going },
  { value: 'ignored', label: 'Ignore' },
  { value: null, label: 'Not marked' },
];

/** The button's icon for a mark (`mixed`: a cluster's hunts marked differently). */
export function markIcon(status: HuntMark | null | 'mixed'): JSX.Element {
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
      return <IconBookmark size={14} />;
  }
}

/** Going stands out (filled green), Interested is the accent, Ignored and Mixed stay quiet (gray). */
export function markButtonLook(status: HuntMark | null | 'mixed'): Pick<ButtonProps, 'variant' | 'color'> {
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
