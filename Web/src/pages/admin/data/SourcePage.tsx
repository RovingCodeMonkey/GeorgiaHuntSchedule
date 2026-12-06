import { Anchor, Badge, Button, Group, NumberInput, Paper, Stack, Table, Text, Title } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconCloudDownload, IconPencil, IconRefresh } from '@tabler/icons-react';
import { useQueryClient } from '@tanstack/react-query';
import { getRouteApi, useNavigate } from '@tanstack/react-router';
import { useState, type JSX, type SubmitEvent } from 'react';
import { adminWrites, seedFileUrl, useDataSources, useSourceLoads, type DataSourceSummary } from '../../../admin/api';
import {
  checkResultText,
  countsLabel,
  latestCompletedSeason,
  originLabel,
  seasonLabel,
  seasonsHeld,
  STATUS_BADGES,
} from '../../../admin/data';
import { whenLabel } from '../../../admin/format';
import { AdminPageHeader, ErrorAlert, QueryView } from '../../../admin/ui';
import { can, useMe } from '../../../auth/session';
import { AnchorLink } from '../../../components/AnchorLink';
import { ButtonLink } from '../../../components/ButtonLink';
import { SourceBadgeView } from './SourceBadgeView';

const route = getRouteApi('/signed-in/admin/data/$key');

/** One source: its ways in, and every load (newest first) with preview, restore and seed file. */
export function SourcePage(): JSX.Element {
  const { key } = route.useParams();
  const sources = useDataSources();
  return (
    <QueryView query={sources}>
      {(list) => {
        const source = list.find((s) => s.key === key);
        if (!source) {
          return (
            <Stack gap="sm">
              <AdminPageHeader title="Unknown data source" />
              <AnchorLink to="/admin/data">Back to data sources</AnchorLink>
            </Stack>
          );
        }
        return <SourceView source={source} />;
      }}
    </QueryView>
  );
}

function SourceView({ source }: { readonly source: DataSourceSummary }): JSX.Element {
  const user = useMe().data?.user;
  const loads = useSourceLoads(source.key);
  const canStage = can(user, { data: ['stage'] });
  const canApply = can(user, { data: ['apply'] });
  return (
    <Stack gap="lg">
      <AdminPageHeader
        title={source.name}
        description={`${source.publisher}. ${source.description} Held: ${seasonsHeld(source.seasons, source.seasonUnit)}.`}
        actions={
          <AnchorLink to="/admin/data" size="sm">
            All data sources
          </AnchorLink>
        }
      />
      <Group gap="md" align="flex-start">
        <SourceBadgeView badge={source.badge} />
        <Text size="sm" c="dimmed">
          {source.lastChecked ? `Last checked ${whenLabel(source.lastChecked)}` : 'Never checked'}
        </Text>
        {canStage && source.ways.includes('check') && <CheckNowButton source={source} />}
      </Group>
      {canStage && source.ways.includes('fetch') && <FetchForm source={source} />}
      {canStage && source.ways.includes('form') && (
        <Group>
          <ButtonLink to="/admin/data/$key/edit" params={{ key: source.key }} leftSection={<IconPencil size={18} />}>
            Edit the list
          </ButtonLink>
        </Group>
      )}
      {canStage && !source.ways.some((w) => w === 'fetch' || w === 'form') && (
        <Text size="sm" c="dimmed">
          Fetching is turned off on this server; its seed files are still loaded at start-up.
        </Text>
      )}
      <Stack gap="xs">
        <Title order={2} size="h4">
          Loads
        </Title>
        <QueryView query={loads}>
          {(list) =>
            list.length === 0 ? (
              <Text size="sm" c="dimmed">
                Nothing loaded yet.
              </Text>
            ) : (
              <Table.ScrollContainer minWidth={760}>
                <Table striped verticalSpacing="xs">
                  <Table.Thead>
                    <Table.Tr>
                      <Table.Th>When</Table.Th>
                      {source.seasonal && <Table.Th>{source.seasonUnit === 'spring' ? 'Spring' : 'Season'}</Table.Th>}
                      <Table.Th>How</Table.Th>
                      <Table.Th>Changes</Table.Th>
                      <Table.Th>Status</Table.Th>
                      <Table.Th />
                    </Table.Tr>
                  </Table.Thead>
                  <Table.Tbody>
                    {list.map((load) => (
                      <Table.Tr key={load.id}>
                        <Table.Td>{whenLabel(load.createdAt)}</Table.Td>
                        {source.seasonal && <Table.Td>{seasonLabel(load.seasonStartYear, source.seasonUnit)}</Table.Td>}
                        <Table.Td>{originLabel(load)}</Table.Td>
                        <Table.Td>
                          <Text size="sm">{countsLabel(load.counts)}</Text>
                          {load.errorCount > 0 && (
                            <Text size="xs" c="red">
                              {load.errorCount} errors
                            </Text>
                          )}
                        </Table.Td>
                        <Table.Td>
                          <Badge variant="light" color={STATUS_BADGES[load.status].color}>
                            {STATUS_BADGES[load.status].label}
                          </Badge>
                        </Table.Td>
                        <Table.Td>
                          <Group gap="xs" justify="flex-end" wrap="nowrap">
                            <AnchorLink to="/admin/data/loads/$loadId" params={{ loadId: String(load.id) }} size="sm">
                              {load.status === 'staged' ? 'Review' : 'Preview'}
                            </AnchorLink>
                            {canApply && (load.status === 'applied' || load.status === 'superseded') && (
                              <RestoreButton loadId={load.id} />
                            )}
                            <Anchor href={seedFileUrl(load.id)} size="sm">
                              Seed file
                            </Anchor>
                          </Group>
                        </Table.Td>
                      </Table.Tr>
                    ))}
                  </Table.Tbody>
                </Table>
              </Table.ScrollContainer>
            )
          }
        </QueryView>
      </Stack>
    </Stack>
  );
}

/** Runs the source's daily check now; opens the load it staged, if one. */
function CheckNowButton({ source }: { readonly source: DataSourceSummary }): JSX.Element {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const check = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      const report = await adminWrites.checkSource(source.key);
      await queryClient.invalidateQueries({ queryKey: ['admin', 'data'] });
      notifications.show({ color: report.outcome === 'failed' ? 'red' : 'blue', message: checkResultText(report) });
      const [staged] = report.staged;
      if (report.staged.length === 1 && staged !== undefined) {
        await navigate({ to: '/admin/data/loads/$loadId', params: { loadId: String(staged) } });
      }
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stack gap="xs">
      <Button
        size="xs"
        variant="default"
        loading={busy}
        leftSection={<IconRefresh size={16} />}
        onClick={() => void check()}
      >
        Check now
      </Button>
      <ErrorAlert error={error} />
    </Stack>
  );
}

/** Fetches a season from the source and opens its preview. */
function FetchForm({ source }: { readonly source: DataSourceSummary }): JSX.Element {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const spring = source.seasonUnit === 'spring';
  // Loads are keyed by hunt year; a spring source's field shows the spring (the year after).
  const [season, setSeason] = useState<number>(() => latestCompletedSeason(new Date(), source.seasonUnit));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const submit = async (event: SubmitEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const load = await adminWrites.fetchLoad(source.key, source.seasonal ? season : null);
      await queryClient.invalidateQueries({ queryKey: ['admin', 'data'] });
      await navigate({ to: '/admin/data/loads/$loadId', params: { loadId: String(load.id) } });
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Paper withBorder p="md" radius="md">
      <form onSubmit={(e) => void submit(e)}>
        <Stack gap="sm">
          <Title order={2} size="h4">
            Fetch from {source.publisher}
          </Title>
          <Text size="sm" c="dimmed">
            The source is asked slowly, so this can take a minute. Nothing changes until you apply the preview.
          </Text>
          <Group align="flex-end" gap="sm">
            {source.seasonal && (
              <NumberInput
                label={spring ? 'Spring' : 'Season (first year)'}
                description={spring ? `Hunt year ${seasonLabel(season)}` : seasonLabel(season)}
                value={spring ? season + 1 : season}
                onChange={(v) => {
                  if (typeof v === 'number') setSeason(spring ? v - 1 : v);
                }}
                min={2000}
                max={new Date().getFullYear() + 1}
                w={180}
              />
            )}
            <Button type="submit" loading={busy} leftSection={<IconCloudDownload size={18} />}>
              Fetch and preview
            </Button>
          </Group>
          <ErrorAlert error={error} />
        </Stack>
      </form>
    </Paper>
  );
}

/** Stages an applied load's data again and opens its preview. */
function RestoreButton({ loadId }: { readonly loadId: number }): JSX.Element {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  return (
    <>
      <Button
        size="compact-xs"
        variant="subtle"
        loading={busy}
        onClick={() => {
          setBusy(true);
          setError(null);
          void adminWrites
            .restoreLoad(loadId)
            .then(async (load) => {
              await queryClient.invalidateQueries({ queryKey: ['admin', 'data'] });
              await navigate({ to: '/admin/data/loads/$loadId', params: { loadId: String(load.id) } });
            })
            .catch(setError)
            .finally(() => {
              setBusy(false);
            });
        }}
      >
        Restore
      </Button>
      <ErrorAlert error={error} />
    </>
  );
}
