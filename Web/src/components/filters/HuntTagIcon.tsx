import { ThemeIcon } from '@mantine/core';
import {
  IconMedal,
  IconMoodKid,
  IconSchool,
  IconStar,
  IconTicket,
  IconWheelchair,
  type Icon,
} from '@tabler/icons-react';
import type { JSX } from 'react';
import { SPECIALTY_CHIPS, type SpecialtyTag } from '../../search/specifics';

const ICONS: Readonly<Record<SpecialtyTag, Icon>> = {
  Quota: IconTicket,
  Youth: IconMoodKid,
  Specialty: IconStar,
  'Mobility-Impaired': IconWheelchair,
  Veteran: IconMedal,
  'Hunt & Learn': IconSchool,
};

export interface HuntTagIconProps {
  readonly tag: string;
  readonly size?: number;
}

/**
 * A specialty tag's icon in its colour (Quota a ticket, Youth a child…). Decorative: the tag's name
 * is always written beside it. Nothing for other tags.
 */
export function HuntTagIcon({ tag, size = 18 }: HuntTagIconProps): JSX.Element | null {
  const chip = SPECIALTY_CHIPS.find((c) => c.tag === tag);
  if (!chip) return null;
  const TagIcon = ICONS[chip.tag];
  return (
    <ThemeIcon size={size} radius="xl" variant="light" color={chip.color} aria-hidden>
      <TagIcon size={Math.round(size * 0.7)} stroke={1.8} />
    </ThemeIcon>
  );
}
