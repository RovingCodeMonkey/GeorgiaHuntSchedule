import { Group, Text } from '@mantine/core';
import type { JSX } from 'react';
import { weaponStyle, type LegendWeapon } from '../../calendar/weapons';
import classes from './Calendar.module.css';

/**
 * The weapons on screen as swatches with their names, and what the ‹ › ends mean. Availability puts
 * "Free" first (`free`).
 */
export function WeaponLegend({
  weapons,
  period,
  free = false,
}: {
  readonly weapons: readonly LegendWeapon[];
  /** What the calendar shows. A month's bars are cut at each of its weeks, so there a ‹ or › can lead to the next row. */
  readonly period: 'week' | 'month';
  readonly free?: boolean;
}): JSX.Element {
  return (
    <Group gap="md" role="group" aria-label="Weapon colours">
      {free && (
        <Group gap={6} wrap="nowrap">
          <span className={`${classes.swatch} ${classes.freeSwatch}`} aria-hidden />
          <Text size="xs">Free</Text>
        </Group>
      )}
      {weapons.map((w) => (
        <Group key={w.label} gap={6} wrap="nowrap">
          <span className={classes.swatch} style={weaponStyle(w.color)} aria-hidden />
          <Text size="xs">{w.label}</Text>
        </Group>
      ))}
      <Text size="xs" c="dimmed">
        {period === 'month' ? '‹ › go on in the week before or after' : '‹ › open before or after this week'}
      </Text>
    </Group>
  );
}
