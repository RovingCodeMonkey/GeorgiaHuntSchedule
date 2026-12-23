import { Anchor, Badge, Group, Modal, Paper, Stack, Table, Text, Title } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { IconInfoCircle, IconTrophy } from '@tabler/icons-react';
import { useId, type JSX } from 'react';
import { bestAttendedHunt, inchesLabel, isEstimateScore, ordinal, recordLabel } from '../../antlers/antlers';
import type { HuntDto, PublicLandDto } from '../../api/client';
import { percentLabel } from '../../harvest/labels';
import { daysLabel } from '../../search/format';

type LandTrophy = PublicLandDto['trophy'];

/** "Firearms · 5th of 91 areas with a scored buck", or what the figure is when it isn't a scored buck. */
function scoreNote(trophy: LandTrophy): string | null {
  const a = trophy.antlers;
  if (!a) return null;
  if (a.kind === 'parent') return 'From the larger area this tract belongs to';
  if (a.kind === 'estimate') {
    if (a.source === 'staff') return 'An estimate set by our staff';
    if (a.source === 'list') return `An estimate from ${trophy.publishers.list}`;
    return 'Worked out from records nearby: see "About these scores"';
  }
  const place =
    trophy.place === null
      ? null
      : `${ordinal(trophy.place)} of ${String(trophy.scored_areas)} areas with a scored buck`;
  return [a.method, place].filter(Boolean).join(' · ');
}

/**
 * The area page's "Trophy bucks": the best buck on record there and its place, how often hunters took
 * a buck on the best-attended Deer hunt, and every county's record (county-wide, private land
 * included). Records, never a forecast (DESIGN.md rule 9).
 */
export function AreaTrophy({
  trophy,
  hunts,
}: {
  readonly trophy: LandTrophy;
  readonly hunts: readonly HuntDto[];
}): JSX.Element {
  const headingId = useId();
  const [about, { open, close }] = useDisclosure(false);
  const a = trophy.antlers;
  const hunt = bestAttendedHunt(hunts);
  const history = hunt?.buck_history ?? null;
  const success = percentLabel(history?.avg_success ?? null);
  const note = scoreNote(trophy);

  return (
    <Paper withBorder radius="md" p="md" component="section" aria-labelledby={headingId}>
      <Stack gap="sm">
        <Group justify="space-between" align="baseline" gap="xs">
          <Title order={2} size="h5" id={headingId}>
            Trophy bucks
          </Title>
          <Text size="xs" c="dimmed">
            Record scores, not a forecast ·{' '}
            <Anchor component="button" type="button" size="xs" underline="always" onClick={open}>
              About these scores
            </Anchor>
          </Text>
        </Group>
        <Group gap="xl" align="flex-start">
          <Stack gap={2}>
            {a ? (
              <>
                <Group gap={6}>
                  <IconTrophy size={20} aria-hidden />
                  <Text fw={700} size="lg">
                    {isEstimateScore(a) ? `~${String(Math.floor(a.score_eighths / 8))}″` : inchesLabel(a.score_eighths)}
                  </Text>
                  {a.non_typical && (
                    <Badge size="sm" variant="light" color="gray">
                      Non-typical
                    </Badge>
                  )}
                </Group>
                <Text size="sm">
                  {isEstimateScore(a) ? 'Estimated best buck here' : 'Best scored buck on record here'}
                </Text>
              </>
            ) : (
              <Text size="sm">No scored buck on record here</Text>
            )}
            {note && (
              <Text size="xs" c="dimmed">
                {note}
              </Text>
            )}
          </Stack>
          {hunt && history && success && (
            <Stack gap={2}>
              <Text fw={700} size="lg">
                {success}
              </Text>
              <Text size="sm">of hunters took a buck</Text>
              <Text size="xs" c="dimmed">
                {hunt.start_date && hunt.end_date
                  ? `${daysLabel(hunt.start_date, hunt.end_date)} hunt`
                  : `${hunt.weapon_type} hunt`}
                {history.avg_seasons > 1 ? `, average of ${String(history.avg_seasons)} seasons` : ''}
              </Text>
            </Stack>
          )}
        </Group>
        {trophy.county_records.length > 0 && (
          <Table aria-label="County records">
            <Table.Thead>
              <Table.Tr>
                <Table.Th>County record</Table.Th>
                <Table.Th>Best buck</Table.Th>
                <Table.Th />
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {trophy.county_records.map((r) => (
                <Table.Tr key={r.county}>
                  <Table.Td>{r.county}</Table.Td>
                  <Table.Td>{recordLabel(r)}</Table.Td>
                  <Table.Td ta="right">
                    <Badge
                      size="sm"
                      variant="outline"
                      color="gray"
                      leftSection={<IconInfoCircle size={11} aria-hidden />}
                    >
                      County-wide
                    </Badge>
                  </Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        )}
        {trophy.county_records.length > 0 && (
          <Text size="xs" c="dimmed">
            County records include private land and may not reflect this area.
          </Text>
        )}
      </Stack>
      <Modal opened={about} onClose={close} title="About these scores" size="lg">
        <Stack gap="sm">
          <Text size="sm">
            Scores are antler measurements in inches. Area and county records come from {trophy.publishers.list} and the
            Georgia Deer Registry ({trophy.publishers.registry}); a county shows the higher of the two.
          </Text>
          <Text size="sm">
            A figure with &quot;~&quot; is an estimate, for an area with no scored buck of its own: the larger
            area&apos;s buck, the list&apos;s own estimate, or one worked out from how many big bucks its county has
            produced and how many are checked in there. It is a rough guess.
          </Text>
          <Text size="sm">A record can be decades old. It says what has been taken, not what you will see.</Text>
        </Stack>
      </Modal>
    </Paper>
  );
}
