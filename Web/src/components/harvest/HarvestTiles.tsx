import { Paper, SimpleGrid, Text } from '@mantine/core';
import type { JSX } from 'react';
import { changeColor, changeLabel, gameNoun, pointsLabel } from '../../harvest/labels';
import { change, type HarvestComparison, type HarvestTotals } from '../../harvest/rows';
import type { HarvestAnimal } from '../../harvest/schema';
import { seasonLabelShort } from '../../search/format';
import { percentLabel } from '../results/harvest';

export interface HarvestTilesProps {
  readonly totals: HarvestTotals;
  /** Distinct areas in the rows. */
  readonly areas: number;
  readonly animal: HarvestAnimal;
  /** Like-for-like totals against another season, if one is picked. */
  readonly comparison: { readonly season: number; readonly result: HarvestComparison } | null;
}

/** Totals of the rows shown (every page), and their change from the compared season. */
export function HarvestTiles({ totals, areas, animal, comparison }: HarvestTilesProps): JSX.Element {
  const c = comparison?.result;
  const harvestSub =
    totals.bucks !== null && totals.does !== null
      ? `${totals.bucks.toLocaleString()} bucks · ${totals.does.toLocaleString()} does`
      : undefined;
  return (
    <SimpleGrid cols={{ base: 2, md: 4 }} spacing="xs" aria-label="Totals">
      <Tile
        label="Hunter check-ins"
        value={totals.hunters.toLocaleString()}
        change={c ? changeLabel(change(c.current.hunters, c.previous.hunters)) : null}
      />
      <Tile
        label={`${animal === 'Bear' ? 'Bears' : 'Deer'} harvested`}
        value={`${totals.harvest.toLocaleString()} ${gameNoun(animal, totals.harvest)}`}
        sub={harvestSub}
        change={c ? changeLabel(change(c.current.harvest, c.previous.harvest)) : null}
      />
      <Tile
        label="Success"
        value={percentLabel(totals.success) ?? '—'}
        sub="All harvest ÷ all check-ins"
        change={c ? pointsLabel(c.current.success, c.previous.success) : null}
      />
      <Tile
        label="Areas"
        value={areas.toLocaleString()}
        sub={c ? `${c.areas.toLocaleString()} in both seasons` : undefined}
      />
      {comparison && (
        <Text size="xs" c="dimmed" style={{ gridColumn: '1 / -1' }}>
          Changes compare the same {comparison.result.areas.toLocaleString()} areas in{' '}
          {seasonLabelShort(comparison.season)}.
        </Text>
      )}
    </SimpleGrid>
  );
}

function Tile({
  label,
  value,
  sub,
  change: delta,
}: {
  readonly label: string;
  readonly value: string;
  readonly sub?: string | undefined;
  readonly change?: string | null;
}): JSX.Element {
  return (
    <Paper withBorder radius="md" p="xs">
      <Text size="xs" c="dimmed" tt="uppercase" fw={600}>
        {label}
      </Text>
      <Text size="lg" fw={700}>
        {value}
      </Text>
      {sub && (
        <Text size="xs" c="dimmed">
          {sub}
        </Text>
      )}
      {delta && (
        <Text size="xs" c={changeColor(delta)} fw={600}>
          {delta}
        </Text>
      )}
    </Paper>
  );
}
