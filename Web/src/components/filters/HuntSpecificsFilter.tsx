import { Chip, Group, Stack, Text } from '@mantine/core';
import { IconSparkles } from '@tabler/icons-react';
import { useId, type JSX } from 'react';
import type { LandChangeChip, LandChangeKind } from '../../lands/changes';
import { BAG_RULE_BADGE, isBagRuleTag, type SpecificChip } from '../../search/specifics';
import { BagRuleIcon } from './HuntTagIcon';

export interface HuntSpecificsFilterProps {
  /** The chips the year and side have; deer-only ones only with Deer (`visibleSpecifics`). */
  readonly chips: readonly SpecificChip[];
  readonly value: readonly string[] | undefined;
  readonly onChange: (tags: string[]) => void;
  /** Animals other than Deer are searched too: a deer-only pick then keeps deer hunts only. */
  readonly otherAnimals: boolean;
  /** "New area" and "Expanded area", when the year and side have them (`landChangeChips`). */
  readonly landChips?: readonly LandChangeChip[];
  readonly landValue?: readonly string[] | undefined;
  readonly onLandChange?: (kinds: LandChangeKind[]) => void;
  readonly hideLabel?: boolean;
}

/** Land flags share the chip group with the booklet tags; their values are told apart by this prefix. */
const LAND = 'land:';

/**
 * "Hunt specifics": hunts must have every picked one (Bonus, Buck only, Dog hunting…). The land
 * chips (New area, Expanded area) join them; between those two it is either.
 */
export function HuntSpecificsFilter({
  chips,
  value,
  onChange,
  otherAnimals,
  landChips = [],
  landValue,
  onLandChange,
  hideLabel = false,
}: HuntSpecificsFilterProps): JSX.Element | null {
  const labelId = useId();
  if (chips.length === 0 && landChips.length === 0) return null;
  const picked = value ?? [];
  const landPicked = landValue ?? [];
  const deerPicked = chips.some((c) => c.deerOnly && picked.includes(c.tag));
  return (
    <Stack
      gap={6}
      role="group"
      aria-labelledby={hideLabel ? undefined : labelId}
      aria-label={hideLabel ? 'Hunt specifics' : undefined}
    >
      {!hideLabel && (
        <Text id={labelId} size="sm" fw={500}>
          Hunt specifics
        </Text>
      )}
      <Chip.Group
        multiple
        value={[...picked, ...landPicked.map((k) => LAND + k)]}
        onChange={(next) => {
          // In the chips' order, whatever order they were tapped in.
          const tags = chips.map((c) => c.tag).filter((t) => next.includes(t));
          const kinds = landChips.map((c) => c.kind).filter((k) => next.includes(LAND + k));
          if (tags.length !== picked.length || tags.some((t, i) => t !== picked[i])) onChange(tags);
          if (kinds.length !== landPicked.length || kinds.some((k, i) => k !== landPicked[i])) onLandChange?.(kinds);
        }}
      >
        <Group gap={6}>
          {chips.map((c) =>
            isBagRuleTag(c.tag) ? (
              // The deer bag rules: their badges' icon, and their red once picked.
              <Chip key={c.tag} value={c.tag} size="sm" variant="outline" color={BAG_RULE_BADGE.color}>
                <Group gap={6} wrap="nowrap" component="span">
                  <BagRuleIcon tag={c.tag} size={14} />
                  {c.label}
                </Group>
              </Chip>
            ) : (
              <Chip key={c.tag} value={c.tag} size="sm" variant="outline">
                {c.label}
              </Chip>
            ),
          )}
          {landChips.map((c) => (
            <Chip
              key={c.kind}
              value={LAND + c.kind}
              size="sm"
              variant="outline"
              icon={<IconSparkles size={12} aria-hidden />}
            >
              {c.label}
            </Chip>
          ))}
        </Group>
      </Chip.Group>
      <Text size="xs" c="dimmed">
        Hunts must have every one picked
        {landChips.length > 1 ? ', but New area and Expanded area find either' : ''}.
        {landChips.length > 0 && ' Areas new or expanded last season count too.'}
        {otherAnimals && deerPicked && ' Only deer hunts are shown while a deer choice is picked.'}
      </Text>
    </Stack>
  );
}
