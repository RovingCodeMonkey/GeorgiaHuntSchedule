import {
  ActionIcon,
  Autocomplete,
  Button,
  Group,
  NativeSelect,
  Paper,
  SegmentedControl,
  Stack,
  Table,
  Text,
  TextInput,
  Title,
} from '@mantine/core';
import { IconTrash } from '@tabler/icons-react';
import { useState, type JSX, type SubmitEvent } from 'react';
import {
  antlerDraft,
  antlerList,
  draftChanges,
  hasRow,
  METHOD_CHOICES,
  scoreProblem,
  toMethod,
  withChange,
  withoutRow,
  withRow,
  type AntlersSeed,
  type AntlerTable,
} from '../../../admin/antlers';
import { useLookups, usePublicLands, type DataSourceSummary } from '../../../admin/api';
import { ErrorAlert } from '../../../admin/ui';
import { useStage } from './useStage';

const WORDS = {
  areas: { title: 'Areas', one: 'area', column: 'Area' },
  counties: { title: 'County records', one: 'county', column: 'County' },
} as const;

/**
 * The trophy list in use, one row per area or county: its score as text and how the buck was taken.
 * Staging it goes through the same preview (and clashes) as an uploaded list.
 */
export function AntlersForm({
  source,
  start,
}: {
  readonly source: DataSourceSummary;
  readonly start: AntlersSeed | null;
}): JSX.Element {
  const { busy, error, stage } = useStage(source);
  const lands = usePublicLands();
  const counties = useLookups('county');
  const [before] = useState(() => {
    const draft = antlerDraft(start);
    return draft.source.name === '' ? { ...draft, source: { name: source.publisher, url: null } } : draft;
  });
  const [draft, setDraft] = useState(before);
  const [table, setTable] = useState<AntlerTable>('areas');
  const [filter, setFilter] = useState('');
  const [adding, setAdding] = useState('');

  const words = WORDS[table];
  const rows = draft[table];
  const wanted = filter.trim().toLowerCase();
  const shown = rows.filter((r) => r.name.toLowerCase().includes(wanted));
  const landNames = [...new Set((lands.data ?? []).map((l) => l.name))].sort((a, b) => a.localeCompare(b));
  const names = table === 'areas' ? landNames : (counties.data ?? []).map((c) => c.name);
  const listed = new Set(rows.map((r) => r.name));
  const list = antlerList(draft);
  const changes = draftChanges(before, draft);
  const problems = (['areas', 'counties'] as const).flatMap((t) =>
    draft[t].filter((r) => scoreProblem(r, t) !== null).map((r) => r.name),
  );
  const taken = hasRow(rows, adding);

  const add = (): void => {
    if (adding.trim() === '' || taken) return;
    setDraft((d) => withRow(d, table, adding, landNames, before));
    setAdding('');
    setFilter('');
  };
  const submit = async (event: SubmitEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (list) await stage(null, list);
  };

  return (
    <form onSubmit={(e) => void submit(e)}>
      <Stack gap="md">
        <Group align="flex-start" gap="sm" wrap="wrap">
          <TextInput
            label="Who published the list"
            required
            value={draft.source.name}
            onChange={(e) => {
              const name = e.currentTarget.value;
              setDraft((d) => ({ ...d, source: { ...d.source, name } }));
            }}
            w={{ base: '100%', sm: 320 }}
          />
          <TextInput
            label="Link to the list"
            type="url"
            value={draft.source.url ?? ''}
            onChange={(e) => {
              const url = e.currentTarget.value;
              setDraft((d) => ({ ...d, source: { ...d.source, url } }));
            }}
            w={{ base: '100%', sm: 360 }}
          />
        </Group>
        <SegmentedControl
          aria-label="Which records"
          value={table}
          onChange={(value) => {
            setTable(value);
            setFilter('');
            setAdding('');
          }}
          data={[
            { value: 'areas', label: `Areas (${String(draft.areas.length)})` },
            { value: 'counties', label: `County records (${String(draft.counties.length)})` },
          ]}
          style={{ alignSelf: 'flex-start' }}
        />
        {/* Enter in the find box or a score must not send a half-edited list. */}
        <Paper
          withBorder
          p="md"
          radius="md"
          onKeyDown={(e) => {
            if (e.key === 'Enter' && e.target instanceof HTMLInputElement) e.preventDefault();
          }}
        >
          <Stack gap="sm">
            <Title order={2} size="h4">
              {words.title}
            </Title>
            <Text size="sm" c="dimmed">
              {table === 'areas'
                ? 'Type a score like 162 4/8. Add * for a non-typical rack, or put ~ in front of an estimate.'
                : 'The biggest buck from anywhere in the county, private land too. Add * for a non-typical rack.'}
            </Text>
            <Group align="flex-start" gap="sm" wrap="wrap">
              <TextInput
                label={`Find ${table === 'areas' ? 'an area' : 'a county'}`}
                value={filter}
                onChange={(e) => {
                  setFilter(e.currentTarget.value);
                }}
                w={{ base: '100%', sm: 240 }}
              />
              <Group align="flex-start" gap="xs" wrap="nowrap">
                <Autocomplete
                  label={`Add ${table === 'areas' ? 'an area' : 'a county'}`}
                  data={names.filter((n) => !listed.has(n))}
                  limit={50}
                  value={adding}
                  onChange={setAdding}
                  error={taken ? 'Already in the list' : null}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      add();
                    }
                  }}
                  w={240}
                />
                <Button variant="default" mt={25} onClick={add} disabled={adding.trim() === '' || taken}>
                  Add
                </Button>
              </Group>
            </Group>
            {shown.length === 0 ? (
              <Text size="sm" c="dimmed">
                {rows.length === 0 ? 'None yet.' : `No ${words.one} matches “${filter.trim()}”.`}
              </Text>
            ) : (
              <Table.ScrollContainer type="native" tabIndex={0} minWidth={560}>
                <Table verticalSpacing={4}>
                  <Table.Thead>
                    <Table.Tr>
                      <Table.Th>{words.column}</Table.Th>
                      <Table.Th>Score</Table.Th>
                      <Table.Th>Taken with</Table.Th>
                      <Table.Th aria-label="Remove" />
                    </Table.Tr>
                  </Table.Thead>
                  <Table.Tbody>
                    {shown.map((row) => (
                      <Table.Tr key={row.id}>
                        <Table.Td>
                          {row.name}
                          {row.lands && row.lands.join() !== row.name && (
                            <Text size="xs" c="dimmed">
                              Covers {row.lands.join(', ')}
                            </Text>
                          )}
                        </Table.Td>
                        <Table.Td>
                          <TextInput
                            aria-label={`${row.name}: score`}
                            size="xs"
                            value={row.score}
                            error={scoreProblem(row, table)}
                            onChange={(e) => {
                              const score = e.currentTarget.value;
                              setDraft((d) => withChange(d, table, row.id, { score }));
                            }}
                            w={150}
                          />
                        </Table.Td>
                        <Table.Td>
                          <NativeSelect
                            aria-label={`${row.name}: taken with`}
                            size="xs"
                            data={METHOD_CHOICES}
                            value={row.method ?? ''}
                            onChange={(e) => {
                              const method = toMethod(e.currentTarget.value);
                              setDraft((d) => withChange(d, table, row.id, { method }));
                            }}
                            w={140}
                          />
                        </Table.Td>
                        <Table.Td>
                          <Group justify="flex-end">
                            <ActionIcon
                              variant="subtle"
                              color="red"
                              aria-label={`Remove ${row.name}`}
                              onClick={() => {
                                setDraft((d) => withoutRow(d, table, row.id));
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
          </Stack>
        </Paper>
        <Text size="sm" c="dimmed">
          {changes ?? 'Nothing changed yet'}
          {problems.length > 0 &&
            `. Fix the score of ${problems.slice(0, 3).join(', ')}${problems.length > 3 ? '…' : ''}`}
        </Text>
        <ErrorAlert error={error} />
        <Group>
          <Button type="submit" loading={busy} disabled={changes === null || list === null || list.areas.length === 0}>
            Preview changes
          </Button>
        </Group>
      </Stack>
    </form>
  );
}
