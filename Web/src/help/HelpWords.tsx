import type { HelpIcon, HelpTerm, HelpText } from '@ga-hunts/api/help-page';
import { Anchor, Text } from '@mantine/core';
import {
  IconAdjustmentsHorizontal,
  IconCalendarPlus,
  IconCircleCheck,
  IconDotsVertical,
  IconEyeOff,
  IconSparkles,
  IconStar,
  IconTarget,
  IconTrophy,
  IconUser,
} from '@tabler/icons-react';
import { Fragment, type JSX } from 'react';
import { AnchorLink } from '../components/AnchorLink';
import { BagRuleIcon, HuntTagIcon } from '../components/filters/HuntTagIcon';
import { ANIMAL_ICONS } from '../components/icons/AnimalIcons';
import classes from './help.module.css';

const SIZE = 16;

const animal = (key: keyof typeof ANIMAL_ICONS): JSX.Element => {
  const AnimalIcon = ANIMAL_ICONS[key];
  return <AnimalIcon size={SIZE} />;
};

/** The icons as the screens draw them. Decorative: the word stands beside each. */
const ICONS: Readonly<Record<HelpIcon, JSX.Element>> = {
  deer: animal('deer'),
  bear: animal('bear'),
  hog: animal('hog'),
  turkey: animal('turkey'),
  duck: animal('duck'),
  squirrel: animal('squirrel'),
  filters: <IconAdjustmentsHorizontal size={SIZE} />,
  quota: <HuntTagIcon tag="Quota" size={SIZE} />,
  youth: <HuntTagIcon tag="Youth" size={SIZE} />,
  specialty: <HuntTagIcon tag="Specialty" size={SIZE} />,
  mobility: <HuntTagIcon tag="Mobility-Impaired" size={SIZE} />,
  veteran: <HuntTagIcon tag="Veteran" size={SIZE} />,
  learn: <HuntTagIcon tag="Hunt & Learn" size={SIZE} />,
  bonus: <BagRuleIcon tag="Bonus" size={SIZE} />,
  'antler-restricted': <BagRuleIcon tag="Antler Restricted" size={SIZE} />,
  antlerless: <BagRuleIcon tag="Antlerless Only" size={SIZE} />,
  buck: <BagRuleIcon tag="Buck Only" size={SIZE} />,
  'archery-only': <IconTarget size={SIZE} />,
  'land-change': <IconSparkles size={SIZE} />,
  trophy: <IconTrophy size={SIZE} />,
  star: <IconStar size={SIZE} />,
  plan: <IconCalendarPlus size={SIZE} />,
  going: <IconCircleCheck size={SIZE} />,
  ignored: <IconEyeOff size={SIZE} />,
  menu: <IconDotsVertical size={SIZE} />,
  person: <IconUser size={SIZE} />,
};

/** One paragraph's or point's words (`@ga-hunts/api/help-page`): bold screen words with their icons, and links. */
export function HelpWords({ text }: { readonly text: HelpText }): JSX.Element {
  if (typeof text === 'string') return <>{text}</>;
  return (
    <>
      {text.map((part, i) => {
        if (typeof part === 'string') return <Fragment key={i}>{part}</Fragment>;
        if ('term' in part) return <Term key={i} term={part} />;
        if ('page' in part) {
          return (
            <AnchorLink key={i} to={part.page} inherit underline="always">
              {part.text}
            </AnchorLink>
          );
        }
        if ('part' in part) {
          return (
            <AnchorLink key={i} to="/help" hash={part.part} inherit underline="always">
              {part.text}
            </AnchorLink>
          );
        }
        return (
          <Anchor key={i} href={part.href} inherit underline="always" target="_blank" rel="noreferrer">
            {part.text}
          </Anchor>
        );
      })}
    </>
  );
}

function Term({ term: { term, icon } }: { readonly term: HelpTerm }): JSX.Element {
  return (
    <Text component="strong" inherit fw={600} className={icon === undefined ? undefined : classes.withIcon}>
      {icon !== undefined && (
        <span className={classes.icon} aria-hidden>
          {ICONS[icon]}
        </span>
      )}
      {term}
    </Text>
  );
}
