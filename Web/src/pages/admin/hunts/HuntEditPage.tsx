import '@mantine/core/styles/Grid.layer.css';
import '@mantine/core/styles/Timeline.layer.css';
import { Alert, Button, Grid, Group, Paper, Stack, Text, Timeline, Title } from '@mantine/core';
import { IconArrowLeft, IconRefresh } from '@tabler/icons-react';
import { useQueryClient } from '@tanstack/react-query';
import { getRouteApi, useNavigate } from '@tanstack/react-router';
import { AnchorLink } from '../../../components/AnchorLink';
import { useState, type JSX } from 'react';
import { adminWrites, refreshAfterWrite, useAdminHunt, useAudit, type AdminHuntDetailDto } from '../../../admin/api';
import { saved, whenLabel } from '../../../admin/format';
import { isConflict } from '../../../admin/messages';
import { AdminPageHeader, ConfirmButton, OriginBadge, QueryView } from '../../../admin/ui';
import { pageUserId, samePageUser } from '../../../api/pageUser';
import { useSeasons } from '../../../api/queries';
import { can, useMe } from '../../../auth/session';
import { BookletPanel } from './BookletPanel';
import { HuntForm } from './HuntForm';
import { PendingImportPanel } from './PendingImportPanel';
import { emptyHuntValues, huntBody, huntValues } from './hunt-form';

const editRoute = getRouteApi('/signed-in/admin/hunts/$huntId');

const BackLink = (): JSX.Element => (
  <AnchorLink to="/admin/hunts" size="sm">
    <Group gap={4}>
      <IconArrowLeft size={14} /> All hunts
    </Group>
  </AnchorLink>
);

/** Edit one hunt: save (with the version read), revert to the booklet, delete, and its history. */
export function HuntEditPage(): JSX.Element {
  const huntId = Number(editRoute.useParams().huntId);
  const hunt = useAdminHunt(huntId);
  return (
    <Stack gap="md">
      <BackLink />
      <QueryView query={hunt}>{(data) => <HuntEditor key={data.version} hunt={data} />}</QueryView>
    </Stack>
  );
}

function HuntEditor({ hunt }: { readonly hunt: AdminHuntDetailDto }): JSX.Element {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const user = useMe().data?.user;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const reload = async (): Promise<void> => {
    setError(null);
    await queryClient.invalidateQueries({ queryKey: ['admin', 'hunts', hunt.id] });
  };
  const afterWrite = async (updated: AdminHuntDetailDto, message: string): Promise<void> => {
    // Someone else is signed in here by now: this answer isn't for them.
    const stillTheirs = (): boolean => pageUserId() === user?.id;
    if (!stillTheirs()) return;
    queryClient.setQueryData(['admin', 'hunts', hunt.id], updated);
    await refreshAfterWrite(queryClient);
    if (stillTheirs()) saved(message);
  };

  const hogRule = hunt.origin === 'hog-rule';
  const corpsRule = hunt.origin === 'corps-rule';
  const ruleMade = hogRule || corpsRule;
  return (
    <Stack gap="lg">
      <AdminPageHeader
        title={`${hunt.location_name}: ${hunt.animal}, ${hunt.weapon_type}`}
        description={
          <Group gap="xs" component="span">
            <OriginBadge origin={hunt.origin} />
            <span>
              {hunt.season_start_year}–{hunt.season_start_year + 1}
              {hunt.edited_by && ` · edited by ${hunt.edited_by}, ${whenLabel(hunt.edited_at)}`}
            </span>
          </Group>
        }
      />
      {isConflict(error) && (
        <Alert color="orange" title="This hunt changed while you were editing" role="alert">
          <Stack gap="xs" align="flex-start">
            <Text size="sm">Reload it to see the latest version, then make your change again.</Text>
            <Button size="xs" variant="light" leftSection={<IconRefresh size={14} />} onClick={() => void reload()}>
              Reload
            </Button>
          </Stack>
        </Alert>
      )}
      {corpsRule && (
        <Alert color="teal" title="Made from a Corps project’s rules">
          <Text size="sm">
            This hunt follows Georgia’s statewide or zone seasons, cut to what the Corps project allows. Change those
            seasons, or the project in Data sources › Corps of Engineers lakes, instead.
          </Text>
          <AnchorLink to="/admin/data/$key" params={{ key: 'corps-lands' }} size="sm">
            Open the Corps lakes
          </AnchorLink>
        </Alert>
      )}
      {hogRule && (
        <Alert color="grape" title="Made by the feral hog rule">
          <Text size="sm">
            This feral hog hunt follows the land’s other seasons. Change those seasons, or the land’s Feral hogs
            section, instead.
          </Text>
          {hunt.public_land_id !== null && (
            <AnchorLink to="/admin/public-lands/$landId" params={{ landId: String(hunt.public_land_id) }} size="sm">
              Open the land
            </AnchorLink>
          )}
        </Alert>
      )}
      <PendingImportPanel
        hunt={hunt}
        canAccept={can(user, { hunt: ['revert'] })}
        canDismiss={can(user, { hunt: ['update'] })}
        onAccept={async () =>
          afterWrite(await adminWrites.acceptPendingImport(hunt.id, hunt.version), 'Hunt updated from the import')
        }
        onDismiss={async () =>
          afterWrite(await adminWrites.dismissPendingImport(hunt.id, hunt.version), "Kept this hunt's values")
        }
      />
      <Grid gap="lg" align="flex-start">
        <Grid.Col span={{ base: 12, lg: hunt.booklet ? 7 : 12 }}>
          <Paper withBorder radius="md" p={{ base: 'md', sm: 'lg' }}>
            <HuntForm
              initialValues={huntValues(hunt)}
              submitLabel="Save changes"
              readOnly={ruleMade || !can(user, { hunt: ['update'] })}
              busy={busy}
              error={isConflict(error) ? null : error}
              onSubmit={async (values) => {
                setBusy(true);
                setError(null);
                try {
                  await afterWrite(
                    await adminWrites.updateHunt(hunt.id, { ...huntBody(values), version: hunt.version }),
                    'Hunt saved',
                  );
                } catch (err) {
                  setError(err);
                } finally {
                  setBusy(false);
                }
              }}
              actions={
                <>
                  {hunt.revertible && can(user, { hunt: ['revert'] }) && (
                    <ConfirmButton
                      label="Revert to booklet"
                      color="orange"
                      title="Go back to the booklet's version?"
                      message="Your edits to this hunt are replaced by the booklet's values, and the next import may update it again."
                      confirmLabel="Revert"
                      onConfirm={async () =>
                        afterWrite(await adminWrites.revertHunt(hunt.id, hunt.version), 'Hunt reverted')
                      }
                    />
                  )}
                  {!ruleMade && can(user, { hunt: ['delete'] }) && (
                    <ConfirmButton
                      label="Delete"
                      title="Delete this hunt?"
                      message={
                        hunt.origin === 'import'
                          ? 'It disappears from search now. If the same booklet is imported again, the row comes back.'
                          : 'It disappears from search now.'
                      }
                      confirmLabel="Delete hunt"
                      onConfirm={async () => {
                        const stillTheirs = samePageUser();
                        await adminWrites.deleteHunt(hunt.id, hunt.version);
                        await refreshAfterWrite(queryClient);
                        if (!stillTheirs()) return;
                        saved('Hunt deleted');
                        await navigate({ to: '/admin/hunts' });
                      }}
                    />
                  )}
                </>
              }
            />
          </Paper>
        </Grid.Col>
        {hunt.booklet && (
          <Grid.Col span={{ base: 12, lg: 5 }}>
            <BookletPanel hunt={hunt} />
          </Grid.Col>
        )}
      </Grid>
      {can(user, { audit: ['read'] }) && <HuntHistory huntId={hunt.id} />}
    </Stack>
  );
}

const ACTION_LABELS: Readonly<Record<string, string>> = {
  'hunt.create': 'Added',
  'hunt.update': 'Edited',
  'hunt.revert': 'Reverted to the booklet',
  'hunt.accept-import': 'Updated from a newer import',
  'hunt.dismiss-import': 'Kept its values over a newer import',
  'hunt.delete': 'Deleted',
};

function HuntHistory({ huntId }: { readonly huntId: number }): JSX.Element {
  const audit = useAudit({ entity: 'hunt', entity_id: String(huntId), limit: '20' });
  return (
    <Stack gap="xs">
      <Title order={2} size="h4">
        History
      </Title>
      <QueryView query={audit}>
        {(page) =>
          page.entries.length === 0 ? (
            <Text size="sm" c="dimmed">
              Not changed since it was imported.
            </Text>
          ) : (
            <Timeline bulletSize={12} lineWidth={2}>
              {page.entries.map((e) => (
                <Timeline.Item key={e.id} title={ACTION_LABELS[e.action] ?? e.action}>
                  <Text size="xs" c="dimmed">
                    {e.actorLabel ?? 'Unknown'} · {whenLabel(e.at)}
                  </Text>
                </Timeline.Item>
              ))}
            </Timeline>
          )
        }
      </QueryView>
    </Stack>
  );
}

/** Add a hunt by hand; it is protected from re-imports like an edited row. */
export function HuntNewPage(): JSX.Element {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const seasons = useSeasons();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  return (
    <Stack gap="md">
      <BackLink />
      <AdminPageHeader title="Add a hunt" description="For a season the booklet missed or printed wrongly." />
      <QueryView query={seasons}>
        {(years) => (
          <Paper withBorder radius="md" p={{ base: 'md', sm: 'lg' }}>
            <HuntForm
              initialValues={emptyHuntValues(years.at(-1))}
              seasons={years}
              submitLabel="Add hunt"
              busy={busy}
              error={error}
              onSubmit={async (values) => {
                setBusy(true);
                setError(null);
                const stillTheirs = samePageUser();
                try {
                  const created = await adminWrites.createHunt({
                    ...huntBody(values),
                    season_start_year: Number(values.season_start_year),
                  });
                  await refreshAfterWrite(queryClient);
                  if (!stillTheirs()) return;
                  saved('Hunt added');
                  await navigate({ to: '/admin/hunts/$huntId', params: { huntId: String(created.id) } });
                } catch (err) {
                  setError(err);
                } finally {
                  setBusy(false);
                }
              }}
            />
          </Paper>
        )}
      </QueryView>
    </Stack>
  );
}
