import { ThemeIcon } from '@mantine/core';
import {
  IconCircleMinus,
  IconCirclePlus,
  IconDeer,
  IconMedal,
  IconMoodKid,
  IconRuler2,
  IconSchool,
  IconStar,
  IconTicket,
  IconWheelchair,
  type Icon,
} from '@tabler/icons-react';
import type { JSX } from 'react';
import { SPECIALTY_CHIPS, type BagRuleTag, type SpecialtyTag } from '../../search/specifics';

const ICONS: Readonly<Record<SpecialtyTag, Icon>> = {
  Quota: IconTicket,
  Youth: IconMoodKid,
  Specialty: IconStar,
  'Mobility-Impaired': IconWheelchair,
  Veteran: IconMedal,
  'Hunt & Learn': IconSchool,
};

const BAG_RULE_ICONS: Readonly<Record<BagRuleTag, Icon>> = {
  Bonus: IconCirclePlus,
  'Antler Restricted': IconRuler2,
  'Antlerless Only': IconCircleMinus,
  'Buck Only': IconDeer,
};

/**
 * A deer bag rule's icon, plain (it sits inside a filled badge or a chip). Decorative: the rule's name
 * is always written beside it. Nothing for other tags.
 */
export function BagRuleIcon({ tag, size = 12 }: { readonly tag: string; readonly size?: number }): JSX.Element | null {
  const BagIcon = (BAG_RULE_ICONS as Readonly<Record<string, Icon>>)[tag];
  return BagIcon ? <BagIcon size={size} stroke={2} aria-hidden /> : null;
}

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
