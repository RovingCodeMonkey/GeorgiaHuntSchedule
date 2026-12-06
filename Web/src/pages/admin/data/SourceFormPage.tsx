import { ActionIcon, Autocomplete, Button, Group, Paper, Stack, Table, Text, TextInput, Title } from '@mantine/core';
import { IconTrash } from '@tabler/icons-react';
import { useQueryClient } from '@tanstack/react-query';
import { getRouteApi, useNavigate } from '@tanstack/react-router';
import { useState, type JSX, type SubmitEvent } from 'react';
import { adminWrites, useDataSources, useLookups, useSourceCurrent, type DataSourceSummary } from '../../../admin/api';
import {
  blankCwd,
  countyChoices,
  cwdChanges,
  withCounty,
  withoutCounty,
  withSince,
  type CwdList,
} from '../../../admin/cwd';
import { AdminPageHeader, ErrorAlert, QueryView } from '../../../admin/ui';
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

function FormView({ source }: { readonly source: DataSourceSummary }): JSX.Element {
  const current = useSourceCurrent(source.key);
  return (
    <Stack gap="lg">
      <AdminPageHeader
        title={`Edit: ${source.name}`}
        description="Starts from the list in use. Nothing changes on the site until you apply the preview."
        actions={
          <AnchorLink to="/admin/data/$key" params={{ key: source.key }} size="sm">
            All {source.name} loads
          </AnchorLink>
        }
      />
      <QueryView query={current}>
        {(c) =>
          source.key === 'cwd' ? (
            <CwdForm source={source} start={c.input} key={JSON.stringify(c.input)} />
          ) : (
            <Text size="sm">This source has no form yet.</Text>
          )
        }
      </QueryView>
    </Stack>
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
    try {
      const load = await adminWrites.stageForm(source.key, null, list);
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
              <Table.ScrollContainer minWidth={420}>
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
