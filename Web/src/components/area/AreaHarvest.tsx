import { Group, SegmentedControl, Skeleton, Stack, Table, Text, Title } from '@mantine/core';
import { useId, type JSX } from 'react';
import { HARVEST_LINK } from '../../app/addresses';
import type { HarvestStatDto, NearbyBearHarvest, NearbyTurkeyHarvest } from '../../api/client';
import type { AreaAnimal } from '../../area/schema';
import { areaAnimals, areaTrend, latestRows } from '../../area/harvest';
import { bucksDoesLabel, HARVEST_SOURCE_NOTE } from '../../harvest/labels';
import { seasonLabelShort } from '../../search/format';
import { HarvestRowCells } from '../harvest/HarvestRowCells';
import { SuccessCell } from '../harvest/SuccessCell';
import { AnchorLink } from '../AnchorLink';
import { AreaNearbyPanel } from '../nearby/NearbyHarvest';

/**
 * One land's DNR check-in results, as reported (DESIGN.md rule 9): pooled totals per season since
 * the first one DNR published, then the latest season's rows. With Bear, `bear` (DNR's bear
 * harvest around the area: on the WMA, in its counties, in its zone) leads, check-ins or not.
 * Turkey has no check-ins: its choice shows `turkey` (Game Check on the WMA and in its counties,
 * and the brood survey) alone.
 */
export function AreaHarvest({
  landId,
  stats,
  seasons,
  loading,
  animal: chosen,
  onAnimalChange,
  bear = null,
  turkey = null,
}: {
  readonly landId: number;
  readonly stats: readonly HarvestStatDto[];
  /** Every season DNR has results for (any area). */
  readonly seasons: readonly number[];
  readonly loading: boolean;
  readonly animal: AreaAnimal | undefined;
  readonly onAnimalChange: (animal: AreaAnimal) => void;
  /** Bear harvest around the area; pass it only where bear is hunted. */
  readonly bear?: NearbyBearHarvest | null;
  /** Turkey harvest around the area; pass it only where turkey is hunted. */
  readonly turkey?: NearbyTurkeyHarvest | null;
}): JSX.Element {
  const trendId = useId();
  const latestId = useId();
  if (loading) return <Skeleton height={200} radius="md" />;
  const checkedIn = areaAnimals(stats);
  const animals: AreaAnimal[] = [...checkedIn];
  if (bear && !animals.includes('Bear')) animals.push('Bear');
  if (turkey) animals.push('Turkey');
  const [only] = animals;
  if (only === undefined) {
    return (
      <Text size="sm" c="dimmed">
        DNR has published no check-in results for this area.
      </Text>
    );
  }
  const animal = chosen !== undefined && animals.includes(chosen) ? chosen : only;
  const choice = animals.length > 1 && (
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
  );
  if (animal === 'Turkey') {
    return (
      <Stack gap="md">
        {choice}
        {turkey && <AreaNearbyPanel nearby={turkey} />}
      </Stack>
    );
  }
  const deer = animal === 'Deer';
  const trend = areaTrend(stats, animal, seasons);
  const latest = latestRows(stats, animal);
  const hasCheckIns = checkedIn.includes(animal);

  return (
    <Stack gap="md">
      {choice}

      {animal === 'Bear' && bear && <AreaNearbyPanel nearby={bear} />}

      {hasCheckIns ? (
        <Text size="xs" c="dimmed">
          {HARVEST_SOURCE_NOTE}
        </Text>
      ) : (
        <Text size="sm" c="dimmed">
          DNR has published no check-in results for {deer ? 'deer' : 'bears'} in this area.
        </Text>
      )}

      {hasCheckIns && (
        <Stack gap={6} component="section" aria-labelledby={trendId}>
          <Title order={2} size="h5" id={trendId}>
            {deer ? 'Deer' : 'Bear'} harvest by season
          </Title>
          <Table.ScrollContainer type="native" tabIndex={0} minWidth={360}>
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
                        {deer && <Table.Td ta="right">{bucksDoesLabel(totals.bucks, totals.does) ?? '—'}</Table.Td>}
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
      )}

      {hasCheckIns && latest && (
        <Stack gap={6} component="section" aria-labelledby={latestId}>
          <Group justify="space-between" align="baseline" gap="xs">
            <Title order={2} size="h5" id={latestId}>
              {seasonLabelShort(latest.season)} hunts
            </Title>
            <AnchorLink
              {...HARVEST_LINK}
              search={{ season: latest.season, public_land: [landId], animal: deer ? undefined : 'Bear' }}
              size="sm"
            >
              In harvest results
            </AnchorLink>
          </Group>
          <Table.ScrollContainer type="native" tabIndex={0} minWidth={deer ? 620 : 480}>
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
                    <HarvestRowCells row={r} deer={deer} />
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
