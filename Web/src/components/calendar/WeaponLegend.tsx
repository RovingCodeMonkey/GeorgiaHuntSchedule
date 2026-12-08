import { Group, Text } from '@mantine/core';
import type { JSX } from 'react';
import { weaponStyle, type LegendWeapon } from '../../calendar/weapons';
import classes from './Calendar.module.css';

/** The weapons on screen as swatches with their names, and what the ‹ › ends mean. */
export function WeaponLegend({ weapons }: { readonly weapons: readonly LegendWeapon[] }): JSX.Element {
  return (
    <Group gap="md" role="group" aria-label="Weapon colours">
      {weapons.map((w) => (
        <Group key={w.label} gap={6} wrap="nowrap">
          <span className={classes.swatch} style={weaponStyle(w.color)} aria-hidden />
          <Text size="xs">{w.label}</Text>
        </Group>
      ))}
      <Text size="xs" c="dimmed">
        ‹ › open before or after this week
      </Text>
    </Group>
  );
}
