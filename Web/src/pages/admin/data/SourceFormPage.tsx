import {
  ActionIcon,
  Autocomplete,
  Button,
  Group,
  Paper,
  Select,
  Stack,
  Switch,
  Table,
  Text,
  TextInput,
  Title,
} from '@mantine/core';
import { IconTrash } from '@tabler/icons-react';
import { useQueryClient } from '@tanstack/react-query';
import { getRouteApi, useNavigate } from '@tanstack/react-router';
import { useState, type JSX, type SubmitEvent } from 'react';
import { adminWrites, useDataSources, useLookups, useSourceCurrent, type DataSourceSummary } from '../../../admin/api';
import { samePageUser } from '../../../api/pageUser';
import {
  blankCwd,
  countyChoices,
  cwdChanges,
  isCwdList,
  withCounty,
  withoutCounty,
  withSince,
  type CwdList,
} from '../../../admin/cwd';
import {
  filterCounties,
  isRutMap,
  peakWeekLabel,
  rutChanges,
  rutWeeks,
  withLowSample,
  withPeak,
  type RutMap,
} from '../../../admin/rut';
import { AdminPageHeader, ErrorAlert, QueryView } from '../../../admin/ui';
import { isAntlerList } from '../../../admin/antlers';
import { AntlersForm } from './AntlersForm';
import { BearForm } from './BearForm';
import { CorpsForm } from './CorpsForm';
import { isCorpsList } from '../../../admin/corps';
import { MastForm, MastRoutesView } from './MastForms';
import { AnchorLink } from '../../../components/AnchorLink';
import { todayIso } from '../../../search/when';

const route = getRouteApi('/signed-in/admin/data/$key/edit');

/** A source's form, started from the applied load; saving stages a load and opens its preview. */
export function SourceFormPage(): JSX.Element {
  const { key } = route.useParams();
  const sources = useDataSources();
  return (
    <QueryView query={sources}>
      {(list) => {
        const source = list.find((s) => s.key === key);
        if (!source?.ways.includes('form')) {
          return (
            <Stack gap="sm">
              <AdminPageHeader title="No form for this source" />
              <AnchorLink to="/admin/data">Back to data sources</AnchorLink>
            </Stack>
          );
        }
        return <FormView source={source} />;
      }}
    </QueryView>
  );
}

/** What each form starts from, for the page's description. */
const STARTS_FROM: Partial<Record<DataSourceSummary['key'], string>> = {
  rut: 'Starts from the map in use.',
  mast: 'Starts from the survey held for that year; a new year starts from the route table’s routes.',
  bear: 'Starts from the season held, or a PDF read staged with rows to type; a new season starts from the latest one’s counties and WMAs.',
  'mast-routes': 'Starts from the route table in use.',
  'corps-lands': 'Starts from the projects in use.',
};

function FormView({ source }: { readonly source: DataSourceSummary }): JSX.Element {
  const { load } = route.useSearch();
  return (
    <Stack gap="lg">
      <AdminPageHeader
        title={`Edit: ${source.name}`}
        description={`${STARTS_FROM[source.key] ?? 'Starts from the list in use.'} Nothing changes on the site until you apply the preview.`}
        actions={
          <AnchorLink to="/admin/data/$key" params={{ key: source.key }} size="sm">
            All {source.name} loads
          </AnchorLink>
        }
      />
      {source.key === 'bear' ? (
        <BearForm source={source} loadId={load ?? null} />
      ) : source.key === 'mast' ? (
        <MastForm source={source} />
      ) : source.key === 'mast-routes' ? (
        <MastRoutesView source={source} />
      ) : (
        <CurrentForm source={source} loadId={load ?? null} />
      )}
    </Stack>
  );
}

/** A form over a whole-source input (CWD list, rut map), started from the applied one. */
function CurrentForm({
  source,
  loadId,
}: {
  readonly source: DataSourceSummary;
  /** Start from this load instead (one whose preview found errors). */
  readonly loadId: number | null;
}): JSX.Element {
  const current = useSourceCurrent(source.key, null, loadId);
  return (
    <QueryView query={current}>
      {(c) => {
        const input = c.input;
        if (source.key === 'cwd' && (input === null || isCwdList(input))) {
          return <CwdForm source={source} start={input} key={JSON.stringify(input)} />;
        }
        if (source.key === 'corps-lands' && (input === null || isCorpsList(input))) {
          return <CorpsForm source={source} start={input} key={JSON.stringify(input)} />;
        }
        if (source.key === 'antlers' && (input === null || isAntlerList(input))) {
          return <AntlersForm source={source} start={input} key={JSON.stringify(input)} />;
        }
        if (source.key === 'rut' && input !== null && isRutMap(input)) {
          return <RutForm source={source} start={input} key={JSON.stringify(input)} />;
        }
        if (source.key === 'rut') {
          return <Text size="sm">No rut map is in use yet: upload one on the source’s page.</Text>;
        }
        return <Text size="sm">This source has no form yet.</Text>;
      }}
    </QueryView>
  );
}

/** The CWD county list: DNR's page and date, then each county with the day DNR added it. */
function CwdForm({
  source,
  start,
}: {
  readonly source: DataSourceSummary;
  readonly start: CwdList | null;
}): JSX.Element {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const counties = useLookups('county');
  const [list, setList] = useState<CwdList>(() => start ?? blankCwd(todayIso()));
  const [adding, setAdding] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const choices = countyChoices(
    (counties.data ?? []).map((c) => c.name),
    list,
  );

  const add = (): void => {
    setList((l) => withCounty(l, adding, null));
    setAdding('');
  };

  const submit = async (event: SubmitEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const stillTheirs = samePageUser();
    try {
      const load = await adminWrites.stageForm(source.key, null, list);
      if (!stillTheirs()) return;
      await queryClient.invalidateQueries({ queryKey: ['admin', 'data'] });
      await navigate({ to: '/admin/data/loads/$loadId', params: { loadId: String(load.id) } });
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={(e) => void submit(e)}>
      <Stack gap="md">
        <Group align="flex-start" gap="sm" wrap="wrap">
          <TextInput
            label="DNR page"
            type="url"
            required
            value={list.source_url}
            onChange={(e) => {
              const value = e.currentTarget.value;
              setList((l) => ({ ...l, source_url: value }));
            }}
            w={{ base: '100%', sm: 360 }}
          />
          <TextInput
            label="As of"
            description="The date DNR's page gives for the list"
            type="date"
            required
            value={list.as_of}
            onChange={(e) => {
              const value = e.currentTarget.value;
              setList((l) => ({ ...l, as_of: value }));
            }}
            w={200}
          />
        </Group>

        <Paper withBorder p="md" radius="md">
          <Stack gap="sm">
            <Title order={2} size="h4">
              Counties ({list.counties.length})
            </Title>
            {list.counties.length === 0 ? (
              <Text size="sm" c="dimmed">
                No counties yet.
              </Text>
            ) : (
              <Table.ScrollContainer type="native" tabIndex={0} minWidth={420}>
                <Table verticalSpacing={4}>
                  <Table.Thead>
                    <Table.Tr>
                      <Table.Th>County</Table.Th>
                      <Table.Th>Since (when DNR announced it)</Table.Th>
                      <Table.Th />
                    </Table.Tr>
                  </Table.Thead>
                  <Table.Tbody>
                    {list.counties.map((c) => (
                      <Table.Tr key={c.county}>
                        <Table.Td>{c.county}</Table.Td>
                        <Table.Td>
                          <TextInput
                            aria-label={`${c.county}: since`}
                            type="date"
                            size="xs"
                            value={c.since ?? ''}
                            onChange={(e) => {
                              const value = e.currentTarget.value;
                              setList((l) => withSince(l, c.county, value));
                            }}
                            w={170}
                          />
                        </Table.Td>
                        <Table.Td>
                          <Group justify="flex-end">
                            <ActionIcon
                              variant="subtle"
                              color="red"
                              aria-label={`Remove ${c.county}`}
                              onClick={() => {
                                setList((l) => withoutCounty(l, c.county));
                              }}
                            >
                              <IconTrash size={16} />
                            </ActionIcon>
                          </Group>
                        </Table.Td>
                      </Table.Tr>
                    ))}
                  </Table.Tbody>
                </Table>
              </Table.ScrollContainer>
            )}
            <Group align="flex-end" gap="xs">
              <Autocomplete
                label="Add a county"
                placeholder="County name"
                data={choices}
                value={adding}
                onChange={setAdding}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    add();
                  }
                }}
                w={240}
              />
              <Button variant="default" onClick={add} disabled={adding.trim() === ''}>
                Add
              </Button>
            </Group>
          </Stack>
        </Paper>

        <Text size="sm" c="dimmed">
          {cwdChanges(start, list)}
        </Text>
        <ErrorAlert error={error} />
        <Group>
          <Button type="submit" loading={busy} disabled={list.counties.length === 0}>
            Preview changes
          </Button>
        </Group>
      </Stack>
    </form>
  );
}

/**
 * The rut map in use, one county per row: its peak week (one of the map's weeks) and DNR's "Less
 * certain" flag. A new map, or a week no county has yet, is an upload on the source's page.
 */
function RutForm({ source, start }: { readonly source: DataSourceSummary; readonly start: RutMap }): JSX.Element {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [map, setMap] = useState<RutMap>(start);
  const [filter, setFilter] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const weeks = rutWeeks(start).map((w) => ({ value: w, label: peakWeekLabel(w) }));
  const shown = filterCounties(map, filter);
  const changes = rutChanges(start, map);
  const unchanged = changes === 'No counties changed';

  const submit = async (event: SubmitEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const stillTheirs = samePageUser();
    try {
      const load = await adminWrites.stageForm(source.key, null, map);
      if (!stillTheirs()) return;
      await queryClient.invalidateQueries({ queryKey: ['admin', 'data'] });
      await navigate({ to: '/admin/data/loads/$loadId', params: { loadId: String(load.id) } });
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={(e) => void submit(e)}>
      <Stack gap="md">
        <Text size="sm">
          {map.source.name}.{' '}
          <Text span c="dimmed">
            To load a new map, upload it on the source’s page.
          </Text>
        </Text>
        <Paper withBorder p="md" radius="md">
          <Stack gap="sm">
            <Group justify="space-between" align="flex-end">
              <Title order={2} size="h4">
                Counties ({map.counties.length})
              </Title>
              <TextInput
                label="Find a county"
                value={filter}
                onChange={(e) => {
                  setFilter(e.currentTarget.value);
                }}
                w={220}
              />
            </Group>
            {shown.length === 0 ? (
              <Text size="sm" c="dimmed">
                No county starts with “{filter.trim()}”.
              </Text>
            ) : (
              <Table.ScrollContainer type="native" tabIndex={0} minWidth={420}>
                <Table verticalSpacing={4}>
                  <Table.Thead>
                    <Table.Tr>
                      <Table.Th>County</Table.Th>
                      <Table.Th>Peak week starts</Table.Th>
                      <Table.Th>Less certain</Table.Th>
                    </Table.Tr>
                  </Table.Thead>
                  <Table.Tbody>
                    {shown.map((c) => (
                      <Table.Tr key={c.county}>
                        <Table.Td>{c.county}</Table.Td>
                        <Table.Td>
                          <Select
                            aria-label={`${c.county}: peak week`}
                            size="xs"
                            data={weeks}
                            value={c.peak_start}
                            allowDeselect={false}
                            onChange={(value) => {
                              if (value) setMap((m) => withPeak(m, c.county, value));
                            }}
                            w={130}
                          />
                        </Table.Td>
                        <Table.Td>
                          <Switch
                            aria-label={`${c.county}: less certain`}
                            checked={c.low_sample}
                            onChange={(e) => {
                              const checked = e.currentTarget.checked;
                              setMap((m) => withLowSample(m, c.county, checked));
                            }}
                          />
                        </Table.Td>
                      </Table.Tr>
                    ))}
                  </Table.Tbody>
                </Table>
              </Table.ScrollContainer>
            )}
          </Stack>
        </Paper>
        <Text size="sm" c="dimmed">
          {changes}
        </Text>
        <ErrorAlert error={error} />
        <Group>
          <Button type="submit" loading={busy} disabled={unchanged}>
            Preview changes
          </Button>
        </Group>
      </Stack>
    </form>
  );
}
