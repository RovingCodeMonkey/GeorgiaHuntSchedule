import { Group, SegmentedControl, Skeleton, Stack, Table, Text, Title } from '@mantine/core';
import type { JSX } from 'react';
import type { HarvestStatDto } from '../../api/client';
import { areaAnimals, areaTrend, latestRows } from '../../area/harvest';
import { gameNoun, harvestDates, huntLabel } from '../../harvest/labels';
import { successOf } from '../../harvest/rows';
import type { HarvestAnimal } from '../../harvest/schema';
import { seasonLabelShort } from '../../search/format';
import { SuccessCell } from '../harvest/SuccessCell';
import { AnchorLink } from '../AnchorLink';

/**
 * One land's DNR check-in results, as reported (DESIGN.md rule 9): pooled totals per season since
 * the first one DNR published, then the latest season's rows.
 */
export function AreaHarvest({
  landId,
  stats,
  seasons,
  loading,
  animal: chosen,
  onAnimalChange,
}: {
  readonly landId: number;
  readonly stats: readonly HarvestStatDto[];
  /** Every season DNR has results for (any area). */
  readonly seasons: readonly number[];
  readonly loading: boolean;
  readonly animal: HarvestAnimal | undefined;
  readonly onAnimalChange: (animal: HarvestAnimal) => void;
}): JSX.Element {
  if (loading) return <Skeleton height={200} radius="md" />;
  const animals = areaAnimals(stats);
  const [only] = animals;
  if (only === undefined) {
    return (
      <Text size="sm" c="dimmed">
        DNR has published no check-in results for this area.
      </Text>
    );
  }
  const animal = chosen !== undefined && animals.includes(chosen) ? chosen : only;
  const deer = animal === 'Deer';
  const trend = areaTrend(stats, animal, seasons);
  const latest = latestRows(stats, animal);

  return (
    <Stack gap="md">
      <Text size="xs" c="dimmed">
        Check-in results as Georgia DNR reported them (WMA Hunt Summaries). Hunters are check-ins; success is harvest ÷
        hunters, so it passes 100% where hunters may take more than one.
      </Text>
      {animals.length > 1 && (
        <SegmentedControl
          aria-label="Animal"
          value={animal}
          onChange={(value) => {
            const next = animals.find((a) => a === value);
            if (next) onAnimalChange(next);
          }}
          data={animals}
          style={{ alignSelf: 'flex-start' }}
        />
      )}

      <Stack gap={6} component="section" aria-labelledby="harvest-trend">
        <Title order={2} size="h5" id="harvest-trend">
          {deer ? 'Deer' : 'Bear'} harvest by season
        </Title>
        <Table.ScrollContainer minWidth={360}>
          <Table verticalSpacing={6} fz="sm" striped>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Season</Table.Th>
                <Table.Th ta="right">Check-ins</Table.Th>
                <Table.Th ta="right">{deer ? 'Deer' : 'Bears'}</Table.Th>
                {deer && <Table.Th ta="right">Bucks · does</Table.Th>}
                <Table.Th ta="right">Success</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {[...trend].reverse().map(({ season, totals }) => (
                <Table.Tr key={season}>
                  <Table.Td>{seasonLabelShort(season)}</Table.Td>
                  {totals === null ? (
                    <Table.Td colSpan={deer ? 4 : 3} ta="right">
                      <Text span size="sm" c="dimmed" fs="italic">
                        No figures
                      </Text>
                    </Table.Td>
                  ) : (
                    <>
                      <Table.Td ta="right">{totals.hunters.toLocaleString()}</Table.Td>
                      <Table.Td ta="right">{totals.harvest.toLocaleString()}</Table.Td>
                      {deer && (
                        <Table.Td ta="right">
                          {totals.bucks === null || totals.does === null
                            ? '—'
                            : `${totals.bucks.toLocaleString()} · ${totals.does.toLocaleString()}`}
                        </Table.Td>
                      )}
                      <Table.Td>
                        <SuccessCell rate={totals.success} />
                      </Table.Td>
                    </>
                  )}
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </Table.ScrollContainer>
      </Stack>

      {latest && (
        <Stack gap={6} component="section" aria-labelledby="harvest-latest">
          <Group justify="space-between" align="baseline" gap="xs">
            <Title order={2} size="h5" id="harvest-latest">
              {seasonLabelShort(latest.season)} hunts
            </Title>
            <AnchorLink
              to="/harvest"
              search={{ season: latest.season, public_land: [landId], animal: deer ? undefined : 'Bear' }}
              size="sm"
            >
              In harvest results
            </AnchorLink>
          </Group>
          <Table.ScrollContainer minWidth={deer ? 620 : 480}>
            <Table verticalSpacing={6} fz="sm" striped>
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>Hunt</Table.Th>
                  <Table.Th>Dates</Table.Th>
                  <Table.Th ta="right">Hunters</Table.Th>
                  {deer && <Table.Th ta="right">Bucks</Table.Th>}
                  {deer && <Table.Th ta="right">Does</Table.Th>}
                  <Table.Th ta="right">{deer ? 'Total' : 'Bears'}</Table.Th>
                  <Table.Th ta="right">Success</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {latest.rows.map((r) => (
                  <Table.Tr key={r.id}>
                    <Table.Td>
                      <Text size="sm">{huntLabel(r)}</Text>
                      <Text size="xs" c="dimmed">
                        DNR: {r.sourceHunt}
                      </Text>
                    </Table.Td>
                    <Table.Td style={{ whiteSpace: 'nowrap' }}>
                      <Text size="sm" c={r.startDate === null ? 'dimmed' : undefined}>
                        {harvestDates(r)}
                      </Text>
                    </Table.Td>
                    <Table.Td ta="right">{r.hunterNumber.toLocaleString()}</Table.Td>
                    {deer && <Table.Td ta="right">{r.harvestedMale?.toLocaleString() ?? '—'}</Table.Td>}
                    {deer && <Table.Td ta="right">{r.harvestedFemale?.toLocaleString() ?? '—'}</Table.Td>}
                    <Table.Td ta="right">
                      {r.harvestedTotal.toLocaleString()}
                      <Text span size="xs" c="dimmed" visibleFrom="sm">
                        {' '}
                        {gameNoun(animal, r.harvestedTotal)}
                      </Text>
                    </Table.Td>
                    <Table.Td>
                      <SuccessCell rate={successOf(r)} />
                    </Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          </Table.ScrollContainer>
        </Stack>
      )}
    </Stack>
  );
}
