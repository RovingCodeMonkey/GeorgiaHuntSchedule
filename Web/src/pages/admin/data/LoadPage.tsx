import {
  Alert,
  Anchor,
  Badge,
  Button,
  Group,
  List,
  Paper,
  SegmentedControl,
  Select,
  SimpleGrid,
  Stack,
  Table,
  Text,
  Title,
} from '@mantine/core';
import { IconAlertCircle, IconAlertTriangle } from '@tabler/icons-react';
import { useQueryClient } from '@tanstack/react-query';
import { getRouteApi } from '@tanstack/react-router';
import { openClashes, type ClashAnswerInput } from '@ga-hunts/api/antlers';
import { useMemo, useRef, useState, type JSX } from 'react';
import {
  adminWrites,
  refreshAfterWrite,
  sourceFileUrl,
  useDataLoad,
  useDataSources,
  usePublicLands,
  type DataLoad,
} from '../../../admin/api';
import { cellChanged, cellText, changeColumns, originLabel, seasonLabel, STATUS_BADGES } from '../../../admin/data';
import { saved, whenLabel } from '../../../admin/format';
import { isConflict } from '../../../admin/messages';
import { AdminPageHeader, ErrorAlert, QueryView } from '../../../admin/ui';
import { samePageUser } from '../../../api/pageUser';
import { can, useMe } from '../../../auth/session';
import { AnchorLink } from '../../../components/AnchorLink';
import { ButtonLink } from '../../../components/ButtonLink';
import { ClashChooser } from './ClashChooser';

const route = getRouteApi('/signed-in/admin/data/loads/$loadId');

type ChangeFilter = 'all' | 'added' | 'changed' | 'removed';

/** One load's preview: what applying it would change, what didn't match, and Apply / Discard. */
export function LoadPage(): JSX.Element {
  const loadId = Number(route.useParams().loadId);
  const load = useDataLoad(loadId);
  return <QueryView query={load}>{(data) => <LoadPreviewView load={data} />}</QueryView>;
}

export function LoadPreviewView({ load }: { readonly load: DataLoad }): JSX.Element {
  const user = useMe().data?.user;
  const sources = useDataSources();
  const queryClient = useQueryClient();
  const source = sources.data?.find((s) => s.key === load.sourceKey);
  const name = source?.name ?? load.sourceKey;
  const { preview } = load;
  const staged = load.status === 'staged';
  const canStage = can(user, { data: ['stage'] });
  const canApply = can(user, { data: ['apply'] });
  const [busy, setBusy] = useState<'apply' | 'discard' | 'preview' | null>(null);
  const [error, setError] = useState<unknown>(null);
  // Answers on their way to the server, shown at once; sent one at a time so the last answer wins.
  const [sending, setSending] = useState<Readonly<Record<string, ClashAnswerInput>>>({});
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const waiting = useRef(0);
  const clashes = preview.clashes ?? [];
  const open = openClashes(clashes, load.choices).filter((c) => sending[String(c.landId)] === undefined).length;
  const saving = Object.keys(sending).length > 0;

  const choose = (answers: Readonly<Record<string, ClashAnswerInput>>): void => {
    setError(null);
    setSending((s) => ({ ...s, ...answers }));
    waiting.current++;
    const stillTheirs = samePageUser();
    queue.current = queue.current.then(async () => {
      // One that waited must not go in the name of whoever signed in here meanwhile.
      if (!stillTheirs()) return;
      try {
        const updated = await adminWrites.saveChoices(load.id, answers);
        if (!stillTheirs()) return;
        queryClient.setQueryData(['admin', 'data', 'load', load.id], updated);
        // The counts on the Data sources page, the menu and the Overview.
        void queryClient.invalidateQueries({ queryKey: ['admin', 'data', 'sources'] });
        void queryClient.invalidateQueries({ queryKey: ['admin', 'data', 'loads'] });
      } catch (err) {
        setError(err);
        // Another admin may have applied or discarded it.
        await queryClient.invalidateQueries({ queryKey: ['admin', 'data', 'load', load.id] });
      } finally {
        // The load holds every answer once the last write is back.
        if (--waiting.current === 0) setSending({});
      }
    });
  };

  const run = async (what: 'apply' | 'discard' | 'preview'): Promise<void> => {
    setBusy(what);
    setError(null);
    const stillTheirs = samePageUser();
    try {
      if (what === 'apply') {
        await adminWrites.applyLoad(load.id);
        await refreshAfterWrite(queryClient);
        if (stillTheirs()) saved('Applied');
      } else if (what === 'discard') {
        await adminWrites.discardLoad(load.id);
        await queryClient.invalidateQueries({ queryKey: ['admin', 'data'] });
        if (stillTheirs()) saved('Discarded');
      } else {
        await adminWrites.previewLoad(load.id);
        await queryClient.invalidateQueries({ queryKey: ['admin', 'data'] });
      }
    } catch (err) {
      setError(err);
      // Refused over a clash: the server put the new clashes in the preview.
      if (isConflict(err)) await queryClient.invalidateQueries({ queryKey: ['admin', 'data', 'load', load.id] });
    } finally {
      setBusy(null);
    }
  };

  return (
    <Stack gap="lg">
      <AdminPageHeader
        title={`${name}${load.seasonStartYear === null ? '' : `, ${seasonLabel(load.seasonStartYear, source?.seasonUnit)}`}`}
        description={`${originLabel(load)}, ${whenLabel(load.createdAt)}${
          load.restoredFrom === null ? '' : ` (from load ${String(load.restoredFrom)})`
        }`}
        actions={
          <AnchorLink to="/admin/data/$key" params={{ key: load.sourceKey }} size="sm">
            All {name} loads
          </AnchorLink>
        }
      />
      <Group gap="xs">
        <Badge variant="light" color={STATUS_BADGES[load.status].color}>
          {STATUS_BADGES[load.status].label}
        </Badge>
        {load.appliedAt && (
          <Text size="sm" c="dimmed">
            Applied {whenLabel(load.appliedAt)}
            {load.appliedByLabel && load.origin !== 'seed' ? ` by ${load.appliedByLabel}` : ''}
          </Text>
        )}
      </Group>

      <Group gap="xs" role="group" aria-label="Changes">
        <Badge color="green" variant="light">
          {preview.counts.added} added
        </Badge>
        <Badge color="blue" variant="light">
          {preview.counts.changed} changed
        </Badge>
        <Badge color="red" variant="light">
          {preview.counts.removed} removed
        </Badge>
        <Badge color="gray" variant="light">
          {preview.counts.unchanged} unchanged
        </Badge>
      </Group>

      {preview.facts.length > 0 && (
        <SimpleGrid cols={{ base: 2, sm: 4 }} spacing="xs">
          {preview.facts.map((fact) => (
            <Paper key={fact.label} withBorder p="xs" radius="md">
              <Text size="xs" c="dimmed">
                {fact.label}
              </Text>
              <Text fw={600}>{fact.value}</Text>
            </Paper>
          ))}
        </SimpleGrid>
      )}

      {preview.errors.length > 0 && (
        <Alert color="red" icon={<IconAlertCircle size={18} />} title="Errors: this load can’t be applied">
          <List size="sm">
            {preview.errors.map((e) => (
              <List.Item key={e}>{e}</List.Item>
            ))}
          </List>
        </Alert>
      )}
      {preview.warnings.length > 0 && (
        <Alert color="yellow" icon={<IconAlertTriangle size={18} />} title="Check before applying">
          <List size="sm">
            {preview.warnings.map((w) => (
              <List.Item key={w}>{w}</List.Item>
            ))}
          </List>
        </Alert>
      )}

      {clashes.length > 0 && (
        <ClashChooser
          clashes={clashes}
          choices={load.choices}
          sending={sending}
          open={open}
          staged={staged}
          editable={staged && canApply && busy === null}
          onChoose={choose}
        />
      )}

      {staged && (canApply || canStage) && (
        <Stack gap="xs">
          {isConflict(error) && open > 0 ? (
            <Alert color="orange" title="Staff’s scores changed since this preview" role="alert">
              <Text size="sm">Nothing was applied. Answer the clashes above again, then apply.</Text>
            </Alert>
          ) : isConflict(error) ? (
            <Alert color="orange" title="Another load was applied since this preview" role="alert">
              <Stack gap="xs" align="flex-start">
                <Text size="sm">Preview it again against what is stored now, then decide.</Text>
                <Button size="xs" loading={busy === 'preview'} onClick={() => void run('preview')}>
                  Preview again
                </Button>
              </Stack>
            </Alert>
          ) : (
            <ErrorAlert error={error} />
          )}
          <Group gap="xs">
            {canApply && (
              <Button
                loading={busy === 'apply'}
                disabled={preview.errors.length > 0 || open > 0 || saving || busy !== null}
                onClick={() => void run('apply')}
              >
                Apply
              </Button>
            )}
            {canStage && (
              <Button
                variant="default"
                loading={busy === 'discard'}
                disabled={busy !== null}
                onClick={() => void run('discard')}
              >
                Discard
              </Button>
            )}
            {canStage && (load.sourceKey === 'bear' || load.sourceKey === 'antlers') && (
              <ButtonLink
                variant="default"
                to="/admin/data/$key/edit"
                params={{ key: load.sourceKey }}
                search={{ load: load.id }}
              >
                {preview.errors.length > 0 ? 'Finish in the form' : 'Edit in the form'}
              </ButtonLink>
            )}
            {canStage && (
              <Button
                variant="subtle"
                loading={busy === 'preview'}
                disabled={busy !== null}
                onClick={() => void run('preview')}
              >
                Preview again
              </Button>
            )}
            {open > 0 && (
              <Text size="sm" c="dimmed" role="status">
                {open} still to choose
              </Text>
            )}
          </Group>
        </Stack>
      )}

      {/* An answer refused because someone else applied or discarded the load meanwhile. */}
      {!staged && <ErrorAlert error={error} />}

      {preview.notMatched.length > 0 && (
        <NotMatched load={load} names={preview.notMatched} editable={staged && canApply && canStage} />
      )}

      {preview.looseMatches.length > 0 && (
        <Stack gap="xs">
          <Title order={2} size="h4">
            Matched loosely ({preview.looseMatches.length})
          </Title>
          <Table.ScrollContainer type="native" tabIndex={0} minWidth={520}>
            <Table verticalSpacing={4}>
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>The source says</Table.Th>
                  <Table.Th>Matched to</Table.Th>
                  <Table.Th>How</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {preview.looseMatches.map((m) => (
                  <Table.Tr key={m.sourceName}>
                    <Table.Td>{m.sourceName}</Table.Td>
                    <Table.Td>{m.matchedName}</Table.Td>
                    <Table.Td>{m.method}</Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          </Table.ScrollContainer>
        </Stack>
      )}

      <ChangesTable load={load} />

      {load.archiveKeys.length > 0 && (
        <Stack gap={4}>
          <Title order={2} size="h4">
            Source files
          </Title>
          {load.archiveKeys.map((key, i) => (
            <Anchor key={key} href={sourceFileUrl(load.id, i + 1)} size="sm">
              {key.split('/').pop()}
            </Anchor>
          ))}
        </Stack>
      )}
    </Stack>
  );
}

/** Names the source used that match none of our places, each with a "Match to…" picker. */
function NotMatched({
  load,
  names,
  editable,
}: {
  readonly load: DataLoad;
  readonly names: readonly string[];
  readonly editable: boolean;
}): JSX.Element {
  return (
    <Stack gap="xs">
      <Title order={2} size="h4">
        Not matched ({names.length})
      </Title>
      <Text size="sm" c="dimmed">
        Their rows won’t be stored.
        {editable &&
          ' Match a name to one of our places, or mark it as not one of ours; the preview is then run again.'}
      </Text>
      <Table.ScrollContainer type="native" tabIndex={0} minWidth={editable ? 640 : 320}>
        <Table verticalSpacing={4}>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>The source says</Table.Th>
              {editable && <Table.Th>Our place</Table.Th>}
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {names.map((n) => (
              <Table.Tr key={n}>
                <Table.Td>{n}</Table.Td>
                {editable && (
                  <Table.Td w={420}>
                    <MatchTo loadId={load.id} sourceName={n} />
                  </Table.Td>
                )}
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      </Table.ScrollContainer>
    </Stack>
  );
}

function MatchTo({ loadId, sourceName }: { readonly loadId: number; readonly sourceName: string }): JSX.Element {
  const lands = usePublicLands();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const options = useMemo(
    () =>
      (lands.data ?? [])
        .map((l) => ({ value: String(l.id), label: l.name }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    [lands.data],
  );

  const save = async (alias: { public_land_id: number } | { ignore: true }): Promise<void> => {
    setBusy(true);
    setError(null);
    const stillTheirs = samePageUser();
    try {
      await adminWrites.createAlias({ source_name: sourceName, ...alias });
      // The second step would go out in the name of whoever signed in here meanwhile.
      if (!stillTheirs()) return;
      await adminWrites.previewLoad(loadId);
      await queryClient.invalidateQueries({ queryKey: ['admin', 'data'] });
      if (stillTheirs()) saved(`Saved the spelling “${sourceName}”`);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Group gap="xs" wrap="wrap">
      <Select
        aria-label={`Match “${sourceName}” to`}
        placeholder="Match to…"
        data={options}
        searchable
        size="xs"
        w={260}
        disabled={busy}
        onChange={(value) => {
          if (value !== null) void save({ public_land_id: Number(value) });
        }}
      />
      <Button
        size="compact-xs"
        variant="subtle"
        color="gray"
        disabled={busy}
        onClick={() => void save({ ignore: true })}
      >
        Not one of ours
      </Button>
      <ErrorAlert error={error} />
    </Group>
  );
}

/** The rows the load would add, change or remove, before → after per cell. */
function ChangesTable({ load }: { readonly load: DataLoad }): JSX.Element | null {
  const [filter, setFilter] = useState<ChangeFilter>('all');
  const { changes, counts } = load.preview;
  const shown = filter === 'all' ? changes : changes.filter((c) => c.kind === filter);
  const columns = changeColumns(shown);
  const total = counts.added + counts.changed + counts.removed;
  if (total === 0) {
    return (
      <Text size="sm" c="dimmed">
        No rows would change.
      </Text>
    );
  }
  return (
    <Stack gap="xs">
      <Group justify="space-between" wrap="wrap">
        <Title order={2} size="h4">
          Rows that would change
        </Title>
        <SegmentedControl
          size="xs"
          value={filter}
          onChange={(v) => {
            setFilter(v);
          }}
          data={[
            { value: 'all', label: `All (${String(total)})` },
            { value: 'added', label: `Added (${String(counts.added)})` },
            { value: 'changed', label: `Changed (${String(counts.changed)})` },
            { value: 'removed', label: `Removed (${String(counts.removed)})` },
          ]}
        />
      </Group>
      {changes.length < total && (
        <Text size="xs" c="dimmed">
          Showing the first {changes.length} of {total}.
        </Text>
      )}
      <Table.ScrollContainer type="native" tabIndex={0} minWidth={720}>
        <Table striped verticalSpacing={4} fz="sm">
          <Table.Thead>
            <Table.Tr>
              <Table.Th />
              <Table.Th>Row</Table.Th>
              {columns.map((c) => (
                <Table.Th key={c}>{c}</Table.Th>
              ))}
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {shown.map((change) => (
              <Table.Tr key={`${change.kind}:${change.key}`}>
                <Table.Td>
                  <Badge size="xs" variant="light" color={KIND_COLORS[change.kind]}>
                    {change.kind}
                  </Badge>
                </Table.Td>
                <Table.Td>{change.label}</Table.Td>
                {columns.map((c) => (
                  <Table.Td key={c}>
                    {cellChanged(change, c) ? (
                      <Text size="sm" span>
                        <Text span td="line-through" c="dimmed">
                          {cellText(change.before?.[c])}
                        </Text>{' '}
                        →{' '}
                        <Text span fw={600}>
                          {cellText(change.after?.[c])}
                        </Text>
                      </Text>
                    ) : (
                      cellText((change.after ?? change.before)?.[c])
                    )}
                  </Table.Td>
                ))}
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      </Table.ScrollContainer>
    </Stack>
  );
}

const KIND_COLORS = { added: 'green', changed: 'blue', removed: 'red' } as const;
