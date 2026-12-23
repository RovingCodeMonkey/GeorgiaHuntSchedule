import '@mantine/core/styles/NumberInput.layer.css';
import {
  ActionIcon,
  Badge,
  Button,
  Group,
  NumberInput,
  Paper,
  Select,
  Stack,
  Table,
  Text,
  Textarea,
  TextInput,
  Title,
} from '@mantine/core';
import { IconTrash } from '@tabler/icons-react';
import { useState, type JSX, type SubmitEvent } from 'react';
import { useSourceCurrent, type DataSourceSummary } from '../../../admin/api';
import {
  blankBearSummary,
  blankRows,
  isBearSummary,
  pasteCounts,
  rowName,
  tableSums,
  withCount,
  withoutWma,
  withSubtotal,
  withWma,
  type BearCounts,
  type BearSex,
  type BearSummaryInput,
  type BearTable,
} from '../../../admin/bear';
import { ErrorAlert, QueryView } from '../../../admin/ui';
import { useStage } from './useStage';

/**
 * A season's bear harvest summary: a staged PDF read to finish (`loadId`), or a held season, or the
 * next one (started from the latest season's counties and WMAs with nothing typed).
 */
export function BearForm({
  source,
  loadId,
}: {
  readonly source: DataSourceSummary;
  readonly loadId: number | null;
}): JSX.Element {
  if (loadId !== null) return <LoadedBearForm source={source} loadId={loadId} />;
  return <SeasonBearForm source={source} />;
}

function LoadedBearForm({
  source,
  loadId,
}: {
  readonly source: DataSourceSummary;
  readonly loadId: number;
}): JSX.Element {
  const load = useSourceCurrent(source.key, null, loadId);
  return (
    <QueryView query={load}>
      {(c) =>
        c.input && isBearSummary(c.input) ? (
          <Stack gap="md">
            <Text size="sm">
              From load #{String(loadId)} (season {String(c.input.season)}): rows the PDF reader couldn’t place are
              highlighted.
            </Text>
            <BearGrid key={JSON.stringify(c.input)} source={source} start={c.input} />
          </Stack>
        ) : (
          <Text size="sm">That load isn’t a bear harvest summary.</Text>
        )
      }
    </QueryView>
  );
}

function SeasonBearForm({ source }: { readonly source: DataSourceSummary }): JSX.Element {
  const held = source.seasons;
  const latestHeld = held.at(-1) ?? null;
  const next = (latestHeld ?? new Date().getFullYear() - 2) + 1;
  const [season, setSeason] = useState<number>(next);
  const current = useSourceCurrent(source.key, season);
  const latest = useSourceCurrent(source.key, latestHeld);
  const choices = [
    { value: String(next), label: `${String(next)} (new)` },
    ...[...held].reverse().map((s) => ({ value: String(s), label: String(s) })),
  ];
  return (
    <Stack gap="md">
      <Select
        label="Season"
        description="The fall season the summary covers (its title’s year)"
        data={choices}
        value={String(season)}
        allowDeselect={false}
        onChange={(v) => {
          if (v) setSeason(Number(v));
        }}
        w={200}
      />
      <QueryView query={current}>
        {(c) => (
          <QueryView query={latest}>
            {(l) => {
              const start =
                c.input && isBearSummary(c.input)
                  ? c.input
                  : blankBearSummary(season, l.input && isBearSummary(l.input) ? l.input : null);
              return <BearGrid key={`${String(season)}:${JSON.stringify(start)}`} source={source} start={start} />;
            }}
          </QueryView>
        )}
      </QueryView>
    </Stack>
  );
}

const TABLES: readonly { readonly table: BearTable; readonly title: string; readonly what: string }[] = [
  { table: 'counties', title: 'Counties', what: 'County' },
  { table: 'wmas', title: 'WMAs', what: 'WMA' },
];

/** A count box: blank is null (not typed yet). */
function CountInput({
  label,
  value,
  onChange,
}: {
  readonly label: string;
  readonly value: number | null;
  readonly onChange: (value: number | null) => void;
}): JSX.Element {
  return (
    <NumberInput
      aria-label={label}
      value={value ?? ''}
      onChange={(v) => {
        onChange(typeof v === 'number' ? v : null);
      }}
      min={0}
      max={9999}
      allowDecimal={false}
      allowNegative={false}
      hideControls
      size="xs"
      w={80}
    />
  );
}

function BearGrid({
  source,
  start,
}: {
  readonly source: DataSourceSummary;
  readonly start: BearSummaryInput;
}): JSX.Element {
  const [summary, setSummary] = useState<BearSummaryInput>(start);
  const [pasted, setPasted] = useState('');
  const [pasteResult, setPasteResult] = useState<string | null>(null);
  const [newWma, setNewWma] = useState('');
  const { busy, error, stage } = useStage(source);

  const fill = (): void => {
    const result = pasteCounts(summary, pasted);
    setSummary(result.summary);
    setPasteResult(
      `Filled ${String(result.filled)} rows.${result.unknown.length > 0 ? ` Not found: ${result.unknown.join(', ')}.` : ''}`,
    );
    setPasted('');
  };
  const toType = [...blankRows(summary, 'counties'), ...blankRows(summary, 'wmas')];

  return (
    <form
      onSubmit={(e: SubmitEvent<HTMLFormElement>) => {
        e.preventDefault();
        void stage(summary.season, summary);
      }}
    >
      <Stack gap="md">
        <TextInput
          label="DNR's PDF"
          description="The link on DNR's Harvest Summaries page"
          type="url"
          required
          value={summary.pdf}
          onChange={(e) => {
            const value = e.currentTarget.value;
            setSummary((s) => ({ ...s, pdf: value }));
          }}
          w={{ base: '100%', sm: 560 }}
        />

        <Paper withBorder p="md" radius="md">
          <Stack gap="xs">
            <Textarea
              label="Paste from a spreadsheet"
              description="Rows of a county or WMA name, then legal female and male, separated by tabs or commas"
              autosize
              minRows={2}
              maxRows={8}
              value={pasted}
              onChange={(e) => {
                setPasted(e.currentTarget.value);
              }}
            />
            <Group gap="sm">
              <Button variant="default" onClick={fill} disabled={pasted.trim() === ''}>
                Fill in
              </Button>
              {pasteResult && (
                <Text size="sm" c="dimmed">
                  {pasteResult}
                </Text>
              )}
            </Group>
          </Stack>
        </Paper>

        <Text size="sm" c={toType.length > 0 ? 'orange' : 'dimmed'}>
          {toType.length > 0
            ? `${String(toType.length)} rows to type from the PDF: ${toType.join(', ')}`
            : 'Every row is typed.'}
        </Text>

        <Group align="flex-start" gap="xl" wrap="wrap">
          {TABLES.map(({ table, title, what }) => {
            const rows: readonly (BearSummaryInput[BearTable][number] & BearCounts)[] = summary[table];
            const subtotal = table === 'counties' ? summary.county_subtotal : summary.wma_subtotal;
            const sums = tableSums(summary, table);
            const set = (index: number, sex: BearSex) => (value: number | null) => {
              setSummary((s) => withCount(s, table, index, sex, value));
            };
            const setTotal = (sex: BearSex) => (value: number | null) => {
              setSummary((s) => withSubtotal(s, table, sex, value));
            };
            return (
              <Stack key={table} gap="xs">
                <Title order={3} size="h5">
                  {title}: legal harvest
                </Title>
                <Table withTableBorder verticalSpacing={2} horizontalSpacing="xs" w="auto">
                  <Table.Thead>
                    <Table.Tr>
                      <Table.Th>{what}</Table.Th>
                      <Table.Th>Female</Table.Th>
                      <Table.Th>Male</Table.Th>
                      {table === 'wmas' && <Table.Th aria-label="Remove" />}
                    </Table.Tr>
                  </Table.Thead>
                  <Table.Tbody>
                    {rows.map((r, i) => {
                      const name = rowName(r);
                      const blank = r.female === null || r.male === null;
                      return (
                        <Table.Tr key={name} bg={blank ? 'var(--mantine-color-yellow-light)' : undefined}>
                          <Table.Td>
                            <Text size="sm">{name}</Text>
                          </Table.Td>
                          <Table.Td>
                            <CountInput label={`${name}: female`} value={r.female} onChange={set(i, 'female')} />
                          </Table.Td>
                          <Table.Td>
                            <CountInput label={`${name}: male`} value={r.male} onChange={set(i, 'male')} />
                          </Table.Td>
                          {table === 'wmas' && (
                            <Table.Td>
                              <ActionIcon
                                variant="subtle"
                                color="red"
                                aria-label={`Remove ${name}`}
                                onClick={() => {
                                  setSummary((s) => withoutWma(s, i));
                                }}
                              >
                                <IconTrash size={16} />
                              </ActionIcon>
                            </Table.Td>
                          )}
                        </Table.Tr>
                      );
                    })}
                  </Table.Tbody>
                  <Table.Tfoot>
                    <Table.Tr>
                      <Table.Th>Sum of rows</Table.Th>
                      <Table.Td>{sums.female}</Table.Td>
                      <Table.Td>{sums.male}</Table.Td>
                    </Table.Tr>
                    <Table.Tr>
                      <Table.Th>{what} SubTotal (PDF)</Table.Th>
                      <Table.Td>
                        <CountInput
                          label={`${what} SubTotal: female`}
                          value={subtotal.female}
                          onChange={setTotal('female')}
                        />
                      </Table.Td>
                      <Table.Td>
                        <CountInput
                          label={`${what} SubTotal: male`}
                          value={subtotal.male}
                          onChange={setTotal('male')}
                        />
                      </Table.Td>
                    </Table.Tr>
                  </Table.Tfoot>
                </Table>
                {sums.matches === false && (
                  <Badge color="red" variant="light">
                    Rows don’t add up to the SubTotal row
                  </Badge>
                )}
                {sums.matches === true && (
                  <Badge color="green" variant="light">
                    Rows add up
                  </Badge>
                )}
                {table === 'wmas' && (
                  <Group gap="xs" align="flex-end">
                    <TextInput
                      label="Add a WMA"
                      description="As DNR spells it"
                      value={newWma}
                      onChange={(e) => {
                        setNewWma(e.currentTarget.value);
                      }}
                      size="xs"
                      w={200}
                    />
                    <Button
                      size="xs"
                      variant="default"
                      disabled={newWma.trim() === '' || summary.wmas.some((w) => w.wma === newWma.trim())}
                      onClick={() => {
                        setSummary((s) => withWma(s, newWma));
                        setNewWma('');
                      }}
                    >
                      Add
                    </Button>
                  </Group>
                )}
              </Stack>
            );
          })}
        </Group>

        <Group>
          <Button type="submit" loading={busy}>
            Preview changes
          </Button>
        </Group>
        <ErrorAlert error={error} />
      </Stack>
    </form>
  );
}
