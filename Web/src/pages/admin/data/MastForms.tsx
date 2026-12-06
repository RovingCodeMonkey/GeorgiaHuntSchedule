import {
  ActionIcon,
  Button,
  Group,
  NativeSelect,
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
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useState, type JSX, type SubmitEvent } from 'react';
import { adminWrites, useSourceCurrent, type DataSourceSummary, type SourceFormInput } from '../../../admin/api';
import {
  blankSurvey,
  isMastRoutes,
  isMastSurvey,
  MAST_COLUMNS,
  MAST_RATINGS,
  MAST_REGIONS,
  pasteRatings,
  ratingsTyped,
  routeChanges,
  routeDrafts,
  routesBody,
  withRating,
  type GridRow,
  type MastRating,
  type MastRatingsRow,
  type MastSurveyInput,
  type RouteDraft,
} from '../../../admin/mast';
import { ErrorAlert, QueryView } from '../../../admin/ui';

/** Stages what the form holds and opens the load's preview. */
function useStage(source: DataSourceSummary): {
  busy: boolean;
  error: unknown;
  stage: (season: number | null, input: SourceFormInput) => Promise<void>;
} {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const stage = async (season: number | null, input: SourceFormInput): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      const load = await adminWrites.stageForm(source.key, season, input);
      await queryClient.invalidateQueries({ queryKey: ['admin', 'data'] });
      await navigate({ to: '/admin/data/loads/$loadId', params: { loadId: String(load.id) } });
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, stage };
}

/**
 * A year's acorn survey: the held years and the next one to pick from, then the grid. A new year
 * starts from the route table's routes with nothing rated.
 */
export function MastForm({ source }: { readonly source: DataSourceSummary }): JSX.Element {
  const held = source.seasons;
  const next = (held.at(-1) ?? new Date().getFullYear() - 1) + 1;
  const [season, setSeason] = useState<number>(next);
  const current = useSourceCurrent(source.key, season);
  const routes = useSourceCurrent('mast-routes');
  const choices = [
    { value: String(next), label: `${String(next)} (new)` },
    ...[...held].reverse().map((s) => ({ value: String(s), label: String(s) })),
  ];
  return (
    <Stack gap="md">
      <Select
        label="Survey year"
        description="The September the survey was done"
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
          <QueryView query={routes}>
            {(r) => {
              const table = r.input && isMastRoutes(r.input) ? r.input.routes.map((x) => x.route) : [];
              const start =
                c.input && isMastSurvey(c.input)
                  ? c.input
                  : blankSurvey(
                      season,
                      [...table].sort((a, b) => a.localeCompare(b)),
                    );
              return <SurveyGrid key={`${String(season)}:${JSON.stringify(start)}`} source={source} start={start} />;
            }}
          </QueryView>
        )}
      </QueryView>
    </Stack>
  );
}

const RATING_CHOICES = [{ value: '', label: '—' }, ...MAST_RATINGS.map((r) => ({ value: r, label: r }))];

function SurveyGrid({
  source,
  start,
}: {
  readonly source: DataSourceSummary;
  readonly start: MastSurveyInput;
}): JSX.Element {
  const [survey, setSurvey] = useState<MastSurveyInput>(start);
  const [pasted, setPasted] = useState('');
  const [pasteResult, setPasteResult] = useState<string | null>(null);
  const { busy, error, stage } = useStage(source);

  const rows: { row: GridRow; label: string; ratings: MastRatingsRow }[] = [
    ...survey.routes.map((r) => ({ row: `route:${r.route}` as const, label: r.route, ratings: r })),
    ...survey.ecoregions.map((r) => ({
      row: `region:${r.ecoregion}` as const,
      label: `Region: ${MAST_REGIONS.find((x) => x.key === r.ecoregion)?.label ?? r.ecoregion}`,
      ratings: r,
    })),
    { row: 'total' as const, label: 'North Georgia', ratings: survey.north_georgia },
  ];

  const fill = (): void => {
    const result = pasteRatings(survey, pasted);
    setSurvey(result.survey);
    setPasteResult(
      `Filled ${String(result.filled)} rows.${result.unknown.length > 0 ? ` Not found: ${result.unknown.join(', ')}.` : ''}`,
    );
    setPasted('');
  };

  return (
    <form
      onSubmit={(e: SubmitEvent<HTMLFormElement>) => {
        e.preventDefault();
        void stage(survey.season, survey);
      }}
    >
      <Stack gap="md">
        <Group align="flex-start" gap="sm" wrap="wrap">
          <TextInput
            label="Surveyed on"
            description="The date on DNR's PDF"
            type="date"
            required
            value={survey.surveyed_on}
            onChange={(e) => {
              const value = e.currentTarget.value;
              setSurvey((s) => ({ ...s, surveyed_on: value }));
            }}
            w={200}
          />
          <TextInput
            label="DNR's PDF"
            type="url"
            required
            value={survey.pdf}
            onChange={(e) => {
              const value = e.currentTarget.value;
              setSurvey((s) => ({ ...s, pdf: value }));
            }}
            w={{ base: '100%', sm: 480 }}
          />
        </Group>

        <Paper withBorder p="md" radius="md">
          <Stack gap="xs">
            <Textarea
              label="Paste from a spreadsheet"
              description="Rows of a name and the five ratings in DNR's order (Good, Fair, Poor, G, F, P or blank), separated by tabs or commas"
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

        <Stack gap="xs">
          <Title order={2} size="h4">
            Ratings
          </Title>
          <Table.ScrollContainer minWidth={760}>
            <Table verticalSpacing={4} striped>
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>Route</Table.Th>
                  {MAST_COLUMNS.map((c) => (
                    <Table.Th key={c.key}>{c.label}</Table.Th>
                  ))}
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {rows.map(({ row, label, ratings }) => (
                  <Table.Tr key={row}>
                    <Table.Td>{label}</Table.Td>
                    {MAST_COLUMNS.map((c) => (
                      <Table.Td key={c.key}>
                        <NativeSelect
                          aria-label={`${label}: ${c.label}`}
                          size="xs"
                          data={RATING_CHOICES}
                          value={ratings[c.key] ?? ''}
                          onChange={(e) => {
                            const value = e.currentTarget.value;
                            setSurvey((s) => withRating(s, row, c.key, value === '' ? null : (value as MastRating)));
                          }}
                          w={96}
                        />
                      </Table.Td>
                    ))}
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          </Table.ScrollContainer>
        </Stack>

        <Text size="sm" c="dimmed">
          {ratingsTyped(survey)}. A route missing from the list is added in Acorn survey routes first.
        </Text>
        <ErrorAlert error={error} />
        <Group>
          <Button type="submit" loading={busy}>
            Preview changes
          </Button>
        </Group>
      </Stack>
    </form>
  );
}

/** Our route table: each route's WMA, or a region route's counties. */
export function MastRoutesForm({
  source,
  start,
}: {
  readonly source: DataSourceSummary;
  readonly start: readonly RouteDraft[];
}): JSX.Element {
  const [drafts, setDrafts] = useState<RouteDraft[]>(() => [...start]);
  const [adding, setAdding] = useState('');
  const { busy, error, stage } = useStage(source);
  const changes = routeChanges(start, drafts);
  const set = (index: number, field: keyof RouteDraft, value: string): void => {
    setDrafts((list) => list.map((d, i) => (i === index ? { ...d, [field]: value } : d)));
  };
  const add = (): void => {
    if (adding.trim() === '') return;
    setDrafts((list) => [
      ...list,
      { id: Math.max(0, ...list.map((d) => d.id)) + 1, route: adding.trim(), wma: '', counties: '' },
    ]);
    setAdding('');
  };

  return (
    <form
      onSubmit={(e: SubmitEvent<HTMLFormElement>) => {
        e.preventDefault();
        void stage(null, routesBody(drafts));
      }}
    >
      <Stack gap="md">
        <Text size="sm" c="dimmed">
          A route on a WMA names the WMA (as the booklet spells it). A region route holds WMAs without being one: list
          its counties, and it shows as a nearby route on every WMA in them.
        </Text>
        <Paper withBorder p="md" radius="md">
          <Stack gap="sm">
            <Title order={2} size="h4">
              Routes ({drafts.length})
            </Title>
            <Table.ScrollContainer minWidth={720}>
              <Table verticalSpacing={4}>
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th>Route (as DNR prints it)</Table.Th>
                    <Table.Th>WMA</Table.Th>
                    <Table.Th>Or counties</Table.Th>
                    <Table.Th />
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {drafts.map((d, i) => (
                    <Table.Tr key={d.id}>
                      <Table.Td>
                        <TextInput
                          aria-label={`Route ${String(i + 1)}: name`}
                          size="xs"
                          value={d.route}
                          onChange={(e) => {
                            set(i, 'route', e.currentTarget.value);
                          }}
                        />
                      </Table.Td>
                      <Table.Td>
                        <TextInput
                          aria-label={`${d.route}: WMA`}
                          size="xs"
                          placeholder="Allatoona WMA"
                          value={d.wma}
                          disabled={d.counties.trim() !== ''}
                          onChange={(e) => {
                            set(i, 'wma', e.currentTarget.value);
                          }}
                        />
                      </Table.Td>
                      <Table.Td>
                        <TextInput
                          aria-label={`${d.route}: counties`}
                          size="xs"
                          placeholder="Fannin, Gilmer"
                          value={d.counties}
                          onChange={(e) => {
                            set(i, 'counties', e.currentTarget.value);
                          }}
                        />
                      </Table.Td>
                      <Table.Td>
                        <ActionIcon
                          variant="subtle"
                          color="red"
                          aria-label={`Remove ${d.route}`}
                          onClick={() => {
                            setDrafts((list) => list.filter((_, j) => j !== i));
                          }}
                        >
                          <IconTrash size={16} />
                        </ActionIcon>
                      </Table.Td>
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
            </Table.ScrollContainer>
            <Group align="flex-end" gap="xs">
              <TextInput
                label="Add a route"
                placeholder="Route name"
                value={adding}
                onChange={(e) => {
                  setAdding(e.currentTarget.value);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    add();
                  }
                }}
                w={260}
              />
              <Button variant="default" onClick={add} disabled={adding.trim() === ''}>
                Add
              </Button>
            </Group>
          </Stack>
        </Paper>
        <Text size="sm" c="dimmed">
          {changes}
        </Text>
        <ErrorAlert error={error} />
        <Group>
          <Button type="submit" loading={busy} disabled={changes === 'No routes changed'}>
            Preview changes
          </Button>
        </Group>
      </Stack>
    </form>
  );
}

/** The route table form, started from the table in use. */
export function MastRoutesView({ source }: { readonly source: DataSourceSummary }): JSX.Element {
  const current = useSourceCurrent(source.key);
  return (
    <QueryView query={current}>
      {(c) => {
        const start = routeDrafts(c.input && isMastRoutes(c.input) ? c.input : null);
        return <MastRoutesForm key={JSON.stringify(start)} source={source} start={start} />;
      }}
    </QueryView>
  );
}
