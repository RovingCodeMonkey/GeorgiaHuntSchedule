import '@mantine/core/styles/NumberInput.layer.css';
import {
  Anchor,
  Badge,
  Button,
  FileInput,
  Group,
  NumberInput,
  Paper,
  Stack,
  Table,
  Text,
  TextInput,
  Title,
} from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconCloudDownload, IconPencil, IconRefresh, IconUpload } from '@tabler/icons-react';
import { useQueryClient } from '@tanstack/react-query';
import { getRouteApi, useNavigate } from '@tanstack/react-router';
import { useState, type JSX, type SubmitEvent } from 'react';
import {
  adminWrites,
  seedFileUrl,
  useDataSources,
  useSourceCurrent,
  useSourceLoads,
  type DataSourceSummary,
} from '../../../admin/api';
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
import { JobCards } from '../../../admin/JobCards';
import { followJob, isJob, isUnfinished, useJobs, type JobKind } from '../../../admin/jobs';
import { clashesLabel } from '../../../admin/antlers';
import { isRutMap, needsMapFields } from '../../../admin/rut';
import { AdminPageHeader, ErrorAlert, QueryView } from '../../../admin/ui';
import { samePageUser } from '../../../api/pageUser';
import { can, useMe } from '../../../auth/session';
import { AnchorLink } from '../../../components/AnchorLink';
import { ButtonLink } from '../../../components/ButtonLink';
import { SourceBadgeView } from './SourceBadgeView';

const route = getRouteApi('/signed-in/admin/data/$key');

/** The form button's words, per source ("Edit the list" otherwise). */
const FORM_LABELS: Partial<Record<DataSourceSummary['key'], string>> = {
  rut: 'Fix a county',
  mast: 'Enter a survey',
  'mast-routes': 'Edit the routes',
  bear: 'Type a summary',
};

const OUTLINE_JOBS: readonly JobKind[] = ['land-outlines'];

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
  // Matching every outline takes minutes, so for this source alone the server answers with a job.
  const withJobs = canStage && source.key === 'land-outlines';
  const working = useJobs(OUTLINE_JOBS, withJobs).data?.some(isUnfinished) ?? false;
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
        {canStage && source.ways.includes('check') && <CheckNowButton source={source} working={working} />}
      </Group>
      {canStage && source.ways.includes('fetch') && <FetchForm source={source} working={working} />}
      {withJobs && <JobCards kinds={OUTLINE_JOBS} />}
      {canStage && source.ways.includes('form') && (
        <Group>
          <ButtonLink to="/admin/data/$key/edit" params={{ key: source.key }} leftSection={<IconPencil size={18} />}>
            {FORM_LABELS[source.key] ?? 'Edit the list'}
          </ButtonLink>
        </Group>
      )}
      {canStage && source.ways.includes('upload') && <UploadForm source={source} />}
      {canStage && !source.ways.some((w) => w === 'fetch' || w === 'form' || w === 'upload') && (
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
              <Table.ScrollContainer type="native" tabIndex={0} minWidth={760}>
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
                          {load.status === 'staged' && load.openClashCount > 0 && (
                            <Text size="xs" c="orange">
                              {clashesLabel(load.openClashCount)} to settle
                            </Text>
                          )}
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
                            {source.seedFiles.map((label, part) => (
                              <Anchor key={label} href={seedFileUrl(load.id, part)} size="sm">
                                {source.seedFiles.length > 1 ? `Seed file: ${label}` : label}
                              </Anchor>
                            ))}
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

interface FetchProps {
  readonly source: DataSourceSummary;
  /** Its fetch or check goes on in the background. */
  readonly working: boolean;
}

/** Runs the source's daily check now; opens the load it staged, if one. */
function CheckNowButton({ source, working }: FetchProps): JSX.Element {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const check = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    const stillTheirs = samePageUser();
    try {
      const report = await adminWrites.checkSource(source.key);
      if (!stillTheirs()) return;
      if (isJob(report)) {
        await followJob(queryClient, report);
        return;
      }
      await queryClient.invalidateQueries({ queryKey: ['admin', 'data'] });
      if (!stillTheirs()) return;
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
        loading={busy || working}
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
function FetchForm({ source, working }: FetchProps): JSX.Element {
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
    const stillTheirs = samePageUser();
    try {
      const load = await adminWrites.fetchLoad(source.key, source.seasonal ? season : null);
      if (!stillTheirs()) return;
      if (isJob(load)) {
        await followJob(queryClient, load);
        return;
      }
      await queryClient.invalidateQueries({ queryKey: ['admin', 'data'] });
      if (!stillTheirs()) return;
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
            <Button type="submit" loading={busy || working} leftSection={<IconCloudDownload size={18} />}>
              Fetch and preview
            </Button>
          </Group>
          <ErrorAlert error={error} />
        </Stack>
      </form>
    </Paper>
  );
}

/**
 * Stages a file staff picked and opens its preview. A rut map as CSV holds only the counties, so the
 * map's name, key and DNR link are typed beside it (started from the map in use).
 */
function UploadForm({ source }: { readonly source: DataSourceSummary }): JSX.Element {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const current = useSourceCurrent(source.key);
  const inUse = current.data?.input && isRutMap(current.data.input) ? current.data.input.source : null;
  const [file, setFile] = useState<File | null>(null);
  const [season, setSeason] = useState<number>(() => latestCompletedSeason(new Date(), source.seasonUnit));
  const [map, setMap] = useState<{ key: string; name: string; url: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const withMapFields = source.key === 'rut' && file !== null && needsMapFields(file.name);
  const withLink = source.key === 'bear';
  // The JSON format names its own source; a table doesn't.
  const withListSource = source.key === 'antlers' && file !== null && !/\.json$/i.test(file.name);
  const [listName, setListName] = useState('');
  const [link, setLink] = useState('');
  const fields = map ?? { key: inUse?.key ?? '', name: inUse?.name ?? '', url: inUse?.url ?? '' };
  const setField = (name: keyof typeof fields, value: string): void => {
    setMap({ ...fields, [name]: value });
  };

  const submit = async (event: SubmitEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (!file) return;
    setBusy(true);
    setError(null);
    const stillTheirs = samePageUser();
    try {
      const load = await adminWrites.uploadLoad(source.key, file, {
        season: source.seasonal ? season : null,
        ...(withMapFields ? { sourceKey: fields.key, sourceName: fields.name, sourceUrl: fields.url } : {}),
        ...(withLink ? { sourceUrl: link } : {}),
        ...(withListSource ? { sourceName: listName, sourceUrl: link } : {}),
      });
      await queryClient.invalidateQueries({ queryKey: ['admin', 'data'] });
      if (!stillTheirs()) return;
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
            Upload a file
          </Title>
          <Text size="sm" c="dimmed">
            {source.key === 'rut'
              ? 'A new map: the committed rut-ga.json format, or a CSV with a county,peak_start,low_sample header (weeks as MM-DD or M/D; low_sample yes or no). Nothing changes until you apply the preview.'
              : source.key === 'bear'
                ? 'DNR’s North Georgia Black Bear Harvest Summary PDF. Its tables are read where that is certain; rows it can’t place are left blank for you to type in the form. Nothing changes until you apply the preview.'
                : source.key === 'antlers'
                  ? 'A CSV with Public_Hunting_Area, Score, Score_Type, Weapon_Type and County_Record_Reference columns (rows marked Estimate are skipped), or one with County, Score, Method to replace only the county records. The committed antlers-ga.json format works too. Nothing changes until you apply the preview.'
                  : 'Nothing changes until you apply the preview.'}
          </Text>
          <Group align="flex-end" gap="sm" wrap="wrap">
            <FileInput
              label="File"
              placeholder="Pick a file"
              accept={source.uploadExtensions.map((e) => `.${e}`).join(',')}
              value={file}
              onChange={setFile}
              clearable
              w={{ base: '100%', sm: 280 }}
            />
            {source.seasonal && (
              <NumberInput
                label="Season (first year)"
                value={season}
                onChange={(v) => {
                  if (typeof v === 'number') setSeason(v);
                }}
                min={2000}
                max={new Date().getFullYear() + 1}
                w={180}
              />
            )}
          </Group>
          {withLink && (
            <TextInput
              label="DNR's link to the PDF"
              description="From DNR's Harvest Summaries page"
              type="url"
              required
              value={link}
              onChange={(e) => {
                setLink(e.currentTarget.value);
              }}
              w={{ base: '100%', sm: 560 }}
            />
          )}
          {withListSource && (
            <Group align="flex-start" gap="sm" wrap="wrap">
              <TextInput
                label="Who published the list"
                description={`Blank: ${source.publisher}`}
                value={listName}
                onChange={(e) => {
                  setListName(e.currentTarget.value);
                }}
                w={{ base: '100%', sm: 360 }}
              />
              <TextInput
                label="Link to the list"
                description="If it is on the web"
                type="url"
                value={link}
                onChange={(e) => {
                  setLink(e.currentTarget.value);
                }}
                w={{ base: '100%', sm: 360 }}
              />
            </Group>
          )}
          {withMapFields && (
            <Group align="flex-start" gap="sm" wrap="wrap">
              <TextInput
                label="Map name"
                required
                value={fields.name}
                onChange={(e) => {
                  setField('name', e.currentTarget.value);
                }}
                w={{ base: '100%', sm: 360 }}
              />
              <TextInput
                label="Map key"
                description="A new key keeps the old map stored, to restore"
                required
                value={fields.key}
                onChange={(e) => {
                  setField('key', e.currentTarget.value);
                }}
                w={220}
              />
              <TextInput
                label="DNR link"
                type="url"
                required
                value={fields.url}
                onChange={(e) => {
                  setField('url', e.currentTarget.value);
                }}
                w={{ base: '100%', sm: 320 }}
              />
            </Group>
          )}
          <Group>
            <Button type="submit" loading={busy} disabled={file === null} leftSection={<IconUpload size={18} />}>
              Upload and preview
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
          const stillTheirs = samePageUser();
          void adminWrites
            .restoreLoad(loadId)
            .then(async (load) => {
              await queryClient.invalidateQueries({ queryKey: ['admin', 'data'] });
              if (!stillTheirs()) return;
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
