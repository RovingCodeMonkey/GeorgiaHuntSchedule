import '@mantine/core/styles/NumberInput.layer.css';
import {
  Anchor,
  Badge,
  Button,
  Group,
  NumberInput,
  Paper,
  SegmentedControl,
  Select,
  Stack,
  Switch,
  Table,
  Text,
  Textarea,
  TextInput,
  Title,
} from '@mantine/core';
import { schemaResolver, useForm } from '@mantine/form';
import { useQueryClient } from '@tanstack/react-query';
import { getRouteApi } from '@tanstack/react-router';
import { useId, useState, type JSX } from 'react';
import {
  adminWrites,
  refreshAfterWrite,
  useLandChanges,
  usePublicLands,
  type AdminLandChangeDto,
} from '../../../admin/api';
import { saved } from '../../../admin/format';
import {
  acresChangeLabel,
  BLANK_LAND_CHANGE,
  flagSeasons,
  LAND_CHANGE_KIND_LABELS,
  LAND_CHANGE_ORIGIN_LABELS,
  LAND_CHANGE_STATUS_BADGES,
  landChangeBody,
  landChangeFormSchema,
  landChangeStatus,
  reviewRows,
  type LandChangeFormValues,
} from '../../../admin/land-changes';
import { AdminPageHeader, ConfirmButton, ErrorAlert, QueryView } from '../../../admin/ui';
import { useSeasons } from '../../../api/queries';
import { samePageUser } from '../../../api/pageUser';
import { can, useMe } from '../../../auth/session';
import { AnchorLink } from '../../../components/AnchorLink';
import { landChangeSentence } from '../../../lands/changes';
import { seasonLabelShort } from '../../../search/format';

const route = getRouteApi('/signed-in/admin/public-lands/changes');

/**
 * "New and expanded land": the flags the booklet import found (on the public site at once) and the
 * ones staff added. After a new booklet, staff glance at its flags: Keep or Remove each.
 */
export function LandChangesPage(): JSX.Element {
  const changes = useLandChanges();
  const search = route.useSearch();
  const navigate = route.useNavigate();
  const canEdit = can(useMe().data?.user, { publicLand: ['update'] });
  const [error, setError] = useState<unknown>(null);
  return (
    <Stack gap="md">
      <AdminPageHeader
        title="New and expanded land"
        description="Lands first open to hunting, or grown by 10% and 100 acres, show a badge for two hunt years and rank a little higher under Recommended. The import finds them from the booklet; remove the wrong ones and add what the booklet can’t show."
      />
      <ErrorAlert error={error} />
      <QueryView query={changes}>
        {(data) => {
          const rows = search.review ? reviewRows(data.changes, data.latestSeason) : data.changes;
          return (
            <Stack gap="md">
              {data.latestSeason !== null && (
                <Switch
                  label={`Only ${seasonLabelShort(data.latestSeason)} flags found by the import (${String(data.unreviewed)} to review)`}
                  checked={search.review ?? false}
                  onChange={(event) => {
                    const review = event.currentTarget.checked;
                    void navigate({ search: review ? { review } : {} });
                  }}
                />
              )}
              <LandChangesTable changes={rows} canEdit={canEdit} showLand onError={setError} />
              {canEdit && <AddLandChange latestSeason={data.latestSeason} onError={setError} />}
            </Stack>
          );
        }}
      </QueryView>
    </Stack>
  );
}

/** The land edit page's flags, with the same buttons. */
export function LandChangesSection({
  landId,
  onError,
}: {
  readonly landId: number;
  readonly onError: (error: unknown) => void;
}): JSX.Element {
  const changes = useLandChanges();
  const canEdit = can(useMe().data?.user, { publicLand: ['update'] });
  const headingId = useId();
  return (
    <Stack gap="sm" component="section" aria-labelledby={headingId}>
      <Stack gap={2}>
        <Title order={2} size="h4" id={headingId}>
          New and expanded
        </Title>
        <Text size="sm" c="dimmed">
          The badge hunters see on this land’s hunts. Add one on{' '}
          <AnchorLink to="/admin/public-lands/changes">New and expanded land</AnchorLink>.
        </Text>
      </Stack>
      <QueryView query={changes}>
        {(data) => (
          <LandChangesTable
            changes={data.changes.filter((c) => c.public_land_id === landId)}
            canEdit={canEdit}
            showLand={false}
            onError={onError}
          />
        )}
      </QueryView>
    </Stack>
  );
}

/** The flags with Keep, Remove and Restore; also the land edit page's list (`showLand` off). */
export function LandChangesTable({
  changes,
  canEdit,
  showLand,
  onError,
}: {
  readonly changes: readonly AdminLandChangeDto[];
  readonly canEdit: boolean;
  readonly showLand: boolean;
  readonly onError: (error: unknown) => void;
}): JSX.Element {
  const queryClient = useQueryClient();
  if (changes.length === 0) {
    return (
      <Text size="sm" c="dimmed">
        No flags.
      </Text>
    );
  }
  const act = async (write: Promise<unknown>, message: string): Promise<void> => {
    onError(null);
    const stillTheirs = samePageUser();
    try {
      await write;
      if (stillTheirs()) saved(message);
    } catch (err) {
      onError(err);
    } finally {
      await refreshAfterWrite(queryClient);
    }
  };
  return (
    <Table.ScrollContainer type="native" tabIndex={0} minWidth={720}>
      <Table striped verticalSpacing="xs">
        <Table.Thead>
          <Table.Tr>
            {showLand && <Table.Th>Land</Table.Th>}
            <Table.Th>Change</Table.Th>
            <Table.Th>Hunt year</Table.Th>
            <Table.Th>Acres</Table.Th>
            <Table.Th>Found by</Table.Th>
            <Table.Th>Status</Table.Th>
            {canEdit && <Table.Th>Actions</Table.Th>}
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {changes.map((c) => {
            const status = landChangeStatus(c);
            const badge = LAND_CHANGE_STATUS_BADGES[status];
            return (
              <Table.Tr key={c.id}>
                {showLand && (
                  <Table.Td>
                    <AnchorLink to="/admin/public-lands/$landId" params={{ landId: String(c.public_land_id) }} fw={500}>
                      {c.land_name}
                    </AnchorLink>
                  </Table.Td>
                )}
                <Table.Td>
                  <Stack gap={2}>
                    <Text size="sm" fw={500}>
                      {LAND_CHANGE_KIND_LABELS[c.kind]}
                    </Text>
                    <Text size="xs" c="dimmed">
                      {landChangeSentence(c)}
                      {c.note && ` ${c.note}`}
                    </Text>
                    {c.source_url && (
                      <Anchor href={c.source_url} target="_blank" rel="noopener noreferrer" size="xs">
                        Source ↗
                      </Anchor>
                    )}
                  </Stack>
                </Table.Td>
                <Table.Td>{seasonLabelShort(c.season)}</Table.Td>
                <Table.Td style={{ whiteSpace: 'nowrap' }}>{acresChangeLabel(c)}</Table.Td>
                <Table.Td>{LAND_CHANGE_ORIGIN_LABELS[c.origin]}</Table.Td>
                <Table.Td>
                  <Badge
                    variant="light"
                    color={badge.color}
                    size="sm"
                    style={{ flexShrink: 0, overflow: 'visible' }}
                    miw="max-content"
                  >
                    {badge.label}
                  </Badge>
                </Table.Td>
                {canEdit && (
                  <Table.Td>
                    <Group gap={6} wrap="nowrap">
                      {status === 'to-review' && (
                        <Button
                          size="compact-sm"
                          variant="light"
                          aria-label={`Keep ${c.land_name}'s flag`}
                          onClick={() => void act(adminWrites.reviewLandChange(c.id, c.version), 'Flag kept')}
                        >
                          Keep
                        </Button>
                      )}
                      {status === 'removed' ? (
                        <Button
                          size="compact-sm"
                          variant="light"
                          aria-label={`Restore ${c.land_name}'s flag`}
                          onClick={() => void act(adminWrites.restoreLandChange(c.id, c.version), 'Flag restored')}
                        >
                          Restore
                        </Button>
                      ) : (
                        <ConfirmButton
                          size="compact-sm"
                          variant="light"
                          label="Remove"
                          aria-label={`Remove ${c.land_name}'s flag`}
                          title={`Remove the flag on ${c.land_name}?`}
                          message="The badge goes from its hunts and the area page, and the next booklet import keeps it removed. You can restore it here."
                          confirmLabel="Remove flag"
                          onConfirm={async () => {
                            const stillTheirs = samePageUser();
                            await adminWrites.dismissLandChange(c.id, c.version);
                            if (stillTheirs()) saved('Flag removed');
                            await refreshAfterWrite(queryClient);
                          }}
                        />
                      )}
                    </Group>
                  </Table.Td>
                )}
              </Table.Tr>
            );
          })}
        </Table.Tbody>
      </Table>
    </Table.ScrollContainer>
  );
}

/** Add a flag the booklet can't show (a tract bought mid-year, a new area announced by DNR). */
function AddLandChange({
  latestSeason,
  onError,
}: {
  readonly latestSeason: number | null;
  readonly onError: (error: unknown) => void;
}): JSX.Element {
  const headingId = useId();
  const queryClient = useQueryClient();
  const lands = usePublicLands();
  const seasons = useSeasons();
  const [busy, setBusy] = useState(false);
  const form = useForm<LandChangeFormValues>({
    initialValues: { ...BLANK_LAND_CHANGE, season: latestSeason === null ? '' : String(latestSeason) },
    validate: schemaResolver(landChangeFormSchema, { sync: true }),
  });
  return (
    <Paper withBorder p="md" component="section" aria-labelledby={headingId}>
      <form
        onSubmit={form.onSubmit(async (values) => {
          onError(null);
          setBusy(true);
          const stillTheirs = samePageUser();
          try {
            await adminWrites.addLandChange(landChangeBody(values));
            if (stillTheirs()) saved('Flag added');
            form.reset();
            await refreshAfterWrite(queryClient);
          } catch (err) {
            onError(err);
          } finally {
            setBusy(false);
          }
        })}
      >
        <Stack gap="sm">
          <Title order={2} size="h4" id={headingId}>
            Add a flag
          </Title>
          <Select
            label="Public land"
            searchable
            data={(lands.data ?? []).map((l) => ({ value: String(l.id), label: l.name }))}
            {...form.getInputProps('landId')}
          />
          <Group align="flex-end" gap="sm">
            <SegmentedControl
              aria-label="Change"
              data={[
                { value: 'new', label: 'New' },
                { value: 'expanded', label: 'Expanded' },
              ]}
              {...form.getInputProps('kind')}
            />
            <Select
              label="First hunt year"
              data={flagSeasons(seasons.data ?? [], latestSeason)}
              w={140}
              {...form.getInputProps('season')}
            />
            <NumberInput
              label="Acres before"
              min={1}
              thousandSeparator=","
              w={140}
              {...form.getInputProps('acresBefore')}
            />
            <NumberInput
              label="Acres after"
              min={1}
              thousandSeparator=","
              w={140}
              {...form.getInputProps('acresAfter')}
            />
          </Group>
          <Textarea
            label="Note"
            description="Shown to hunters under the badge."
            autosize
            minRows={1}
            {...form.getInputProps('note')}
          />
          <TextInput
            label="Link"
            description="DNR's announcement, when there is one."
            {...form.getInputProps('sourceUrl')}
          />
          <Group>
            <Button type="submit" loading={busy}>
              Add flag
            </Button>
          </Group>
        </Stack>
      </form>
    </Paper>
  );
}
