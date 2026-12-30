import '@mantine/core/styles/NumberInput.layer.css';
import {
  Alert,
  Badge,
  Button,
  FileButton,
  Group,
  Loader,
  NumberInput,
  Paper,
  Select,
  SimpleGrid,
  Stack,
  Table,
  TagsInput,
  Text,
  TextInput,
  Title,
} from '@mantine/core';
import { schemaResolver, useForm } from '@mantine/form';
import { LOCATION_TYPES } from '@ga-hunts/api/vocabulary';
import { IconArrowBackUp, IconArrowLeft, IconRefresh, IconUpload } from '@tabler/icons-react';
import { useQueryClient } from '@tanstack/react-query';
import { getRouteApi, useNavigate } from '@tanstack/react-router';
import { lazy, Suspense, useState, type JSX } from 'react';
import type { z } from 'zod';
import {
  adminWrites,
  refreshAfterWrite,
  useLandShapes,
  useLookups,
  usePublicLand,
  type PublicLandDetail,
} from '../../../admin/api';
import { saved } from '../../../admin/format';
import { guessCaption, isWorkedOut, OUTLINE_SOURCE_LABELS, SEED_SOURCE, seedSourceLabel } from '../../../admin/outline';
import { isConflict } from '../../../admin/messages';
import { AdminPageHeader, ConfirmButton, ErrorAlert, QueryView } from '../../../admin/ui';
import { pageUserId, samePageUser } from '../../../api/pageUser';
import { can, useMe } from '../../../auth/session';
import { AnchorLink } from '../../../components/AnchorLink';
import { AmenitiesSection } from './AmenitiesSection';
import { AntlersSection } from './AntlersSection';
import { FeralHogsSection } from './FeralHogsSection';
import { LandChangesSection } from './LandChangesPage';
import { EMPTY_LAND, landBody, landFormSchema, landValues, sourceFromFileName, type LandFormValues } from './land-form';

const LandShapesMap = lazy(() => import('./LandShapesMap'));
const editRoute = getRouteApi('/signed-in/admin/public-lands/$landId');

const BackLink = (): JSX.Element => (
  <AnchorLink to="/admin/public-lands" size="sm">
    <Group gap={4}>
      <IconArrowLeft size={14} /> All public lands
    </Group>
  </AnchorLink>
);

function LandForm({
  initialValues,
  submitLabel,
  onSubmit,
  readOnly = false,
  error,
  actions,
}: {
  readonly initialValues: LandFormValues;
  readonly submitLabel: string;
  readonly onSubmit: (values: z.output<typeof landFormSchema>) => Promise<void>;
  readonly readOnly?: boolean;
  readonly error: unknown;
  readonly actions?: JSX.Element;
}): JSX.Element {
  const form = useForm({
    initialValues,
    validate: schemaResolver(landFormSchema, { sync: true }),
    transformValues: (v) => landFormSchema.parse(v),
  });
  const zones = useLookups('zone');
  const counties = useLookups('county');
  const [busy, setBusy] = useState(false);

  return (
    <form
      noValidate
      onSubmit={form.onSubmit(async (values) => {
        setBusy(true);
        try {
          await onSubmit(values);
        } finally {
          setBusy(false);
        }
      })}
    >
      <fieldset disabled={readOnly} style={{ border: 0, padding: 0, margin: 0 }}>
        <Stack gap="md">
          <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="md">
            <TextInput
              label="Name"
              description="Booklet rows are matched to lands by name"
              withAsterisk
              {...form.getInputProps('name')}
            />
            <Select
              label="Location type"
              clearable
              data={[...LOCATION_TYPES]}
              {...form.getInputProps('location_type')}
            />
            <TagsInput
              label="Deer zones"
              data={zones.data?.map((z) => z.name) ?? []}
              clearable
              {...form.getInputProps('zones')}
            />
            <TagsInput
              label="Counties"
              data={counties.data?.map((c) => c.name) ?? []}
              limit={20}
              clearable
              {...form.getInputProps('counties')}
            />
            <NumberInput
              label="Map point: latitude"
              placeholder="e.g. 34.214966"
              decimalScale={6}
              {...form.getInputProps('lat')}
            />
            <NumberInput
              label="Map point: longitude"
              placeholder="e.g. -84.671466"
              decimalScale={6}
              {...form.getInputProps('lon')}
            />
          </SimpleGrid>
          <ErrorAlert error={error} />
          {!readOnly && (
            <Group gap="xs">
              <Button type="submit" loading={busy}>
                {submitLabel}
              </Button>
              {actions}
            </Group>
          )}
        </Stack>
      </fieldset>
    </form>
  );
}

/** Edit a public land: its details, map point and uploaded shapes. */
export function PublicLandEditPage(): JSX.Element {
  const landId = Number(editRoute.useParams().landId);
  const land = usePublicLand(landId);
  return (
    <Stack gap="md">
      <BackLink />
      <QueryView query={land}>{(data) => <LandEditor key={data.version} land={data} />}</QueryView>
    </Stack>
  );
}

function LandEditor({ land }: { readonly land: PublicLandDetail }): JSX.Element {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const user = useMe().data?.user;
  const [error, setError] = useState<unknown>(null);

  const afterWrite = async (updated: PublicLandDetail, message: string): Promise<void> => {
    // Someone else is signed in here by now: this answer isn't for them.
    const stillTheirs = (): boolean => pageUserId() === user?.id;
    if (!stillTheirs()) return;
    queryClient.setQueryData(['admin', 'public-lands', land.id], updated);
    await refreshAfterWrite(queryClient);
    if (stillTheirs()) saved(message);
  };
  const reload = async (): Promise<void> => {
    setError(null);
    await queryClient.invalidateQueries({ queryKey: ['admin', 'public-lands', land.id] });
  };

  return (
    <Stack gap="lg">
      <AdminPageHeader title={land.name} description={`${String(land.hunts)} hunts linked across all years`} />
      {isConflict(error) && (
        <Alert color="orange" title="This land changed while you were editing" role="alert">
          <Stack gap="xs" align="flex-start">
            <Text size="sm">Reload it to see the latest version, then make your change again.</Text>
            <Button size="xs" variant="light" leftSection={<IconRefresh size={14} />} onClick={() => void reload()}>
              Reload
            </Button>
          </Stack>
        </Alert>
      )}
      <Paper withBorder radius="md" p={{ base: 'md', sm: 'lg' }}>
        <LandForm
          initialValues={landValues(land)}
          submitLabel="Save changes"
          readOnly={!can(user, { publicLand: ['update'] })}
          error={isConflict(error) ? null : error}
          onSubmit={async (values) => {
            setError(null);
            try {
              await afterWrite(
                await adminWrites.updateLand(land.id, { ...landBody(values), version: land.version }),
                'Public land saved',
              );
            } catch (err) {
              setError(err);
            }
          }}
          actions={
            can(user, { publicLand: ['delete'] }) ? (
              <ConfirmButton
                label="Delete"
                title={`Delete ${land.name}?`}
                message={`Its ${String(land.hunts)} hunts stay in search under their booklet names, but lose their map location.`}
                confirmLabel="Delete land"
                onConfirm={async () => {
                  const stillTheirs = samePageUser();
                  await adminWrites.deleteLand(land.id, land.version);
                  await refreshAfterWrite(queryClient);
                  if (!stillTheirs()) return;
                  saved('Public land deleted');
                  await navigate({ to: '/admin/public-lands' });
                }}
              />
            ) : undefined
          }
        />
      </Paper>
      <ShapesSection land={land} onChanged={afterWrite} onError={setError} />
      <AntlersSection landId={land.id} onError={setError} />
      <AmenitiesSection landId={land.id} version={land.version} onError={setError} />
      <FeralHogsSection landId={land.id} version={land.version} onError={setError} />
      <LandChangesSection landId={land.id} onError={setError} />
    </Stack>
  );
}

function ShapesSection({
  land,
  onChanged,
  onError,
}: {
  readonly land: PublicLandDetail;
  readonly onChanged: (land: PublicLandDetail, message: string) => Promise<void>;
  readonly onError: (error: unknown) => void;
}): JSX.Element {
  const user = useMe().data?.user;
  const queryClient = useQueryClient();
  const shapes = useLandShapes(land.id);
  const [fileError, setFileError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const sources = [...new Set(land.geometries.map((g) => g.source))];
  const outline = land.outline;
  const guess = guessCaption(outline);

  const restore = async (): Promise<void> => {
    setRestoring(true);
    try {
      await changed(await adminWrites.restoreOutline(land.id, land.version), 'Published outline restored');
    } catch (err) {
      onError(err);
    } finally {
      setRestoring(false);
    }
  };

  const changed = async (updated: PublicLandDetail, message: string): Promise<void> => {
    await queryClient.invalidateQueries({ queryKey: ['admin', 'public-lands', land.id, 'geometries'] });
    await onChanged(updated, message);
  };

  const upload = async (file: File | null): Promise<void> => {
    if (!file) return;
    setFileError(null);
    let geojson: unknown;
    try {
      geojson = JSON.parse(await file.text());
    } catch {
      setFileError(`${file.name} isn’t valid GeoJSON (it could not be read as JSON).`);
      return;
    }
    setUploading(true);
    try {
      await changed(
        await adminWrites.uploadShapes(land.id, land.version, sourceFromFileName(file.name), geojson),
        `Shapes from ${file.name} saved`,
      );
    } catch (err) {
      onError(err);
    } finally {
      setUploading(false);
    }
  };

  return (
    <Stack gap="sm">
      <Group justify="space-between" align="flex-end">
        <Stack gap={2}>
          <Title order={2} size="h4">
            Boundaries and points
          </Title>
          <Text size="sm" c="dimmed">
            Distances use the nearest edge of these shapes (0 inside). Uploading a file again replaces its shapes, and
            any upload replaces the published outline.
          </Text>
        </Stack>
        {can(user, { geometry: ['upload'] }) && (
          <FileButton onChange={(f) => void upload(f)} accept=".geojson,.json,application/geo+json,application/json">
            {(props) => (
              <Button {...props} variant="light" leftSection={<IconUpload size={16} />} loading={uploading}>
                Upload GeoJSON
              </Button>
            )}
          </FileButton>
        )}
      </Group>
      {fileError && (
        <Alert color="red" role="alert">
          {fileError}
        </Alert>
      )}
      {outline && !outline.shown && (
        <Alert color="gray" title="Published outline not shown">
          <Stack gap="xs" align="flex-start">
            <Text size="sm">
              {outline.hiddenByStaff
                ? `Staff removed the ${OUTLINE_SOURCE_LABELS[outline.source]} outline, so the area shows its map point.`
                : `The shapes uploaded here replace the ${OUTLINE_SOURCE_LABELS[outline.source]} outline. Remove them to show it again.`}
            </Text>
            {outline.hiddenByStaff && can(user, { geometry: ['upload'] }) && (
              <Button
                size="xs"
                variant="light"
                leftSection={<IconArrowBackUp size={14} />}
                loading={restoring}
                onClick={() => void restore()}
              >
                Restore published outline
              </Button>
            )}
          </Stack>
        </Alert>
      )}
      {sources.length > 0 && (
        <Table verticalSpacing="xs">
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Source</Table.Th>
              <Table.Th>Shapes</Table.Th>
              <Table.Th aria-label="Actions" />
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {sources.map((source) => (
              <Table.Tr key={source}>
                <Table.Td>
                  {source === 'csv' ? (
                    'Map point (set above)'
                  ) : source === SEED_SOURCE ? (
                    <Stack gap={4}>
                      <Group gap="xs">
                        <Text size="sm">{seedSourceLabel(outline)}</Text>
                        {guess && (
                          <Badge size="sm" color={isWorkedOut(outline) ? 'cyan' : 'orange'} variant="light">
                            {isWorkedOut(outline) ? 'Worked out from federal maps' : 'Guessed: please check'}
                          </Badge>
                        )}
                      </Group>
                      {guess && (
                        <Text size="xs" c="dimmed">
                          {guess}
                        </Text>
                      )}
                    </Stack>
                  ) : (
                    source
                  )}
                </Table.Td>
                <Table.Td>
                  {land.geometries
                    .filter((g) => g.source === source)
                    .map((g) => `${String(g.count)} ${g.kind}`)
                    .join(', ')}
                </Table.Td>
                <Table.Td ta="right">
                  {source !== 'csv' && can(user, { geometry: ['delete'] }) && (
                    <ConfirmButton
                      size="xs"
                      label="Remove"
                      title={
                        source === SEED_SOURCE ? 'Hide the published outline?' : `Remove the shapes from ${source}?`
                      }
                      message={
                        source === SEED_SOURCE
                          ? 'The area will show its map point only, and later data updates keep it hidden. You can restore it here.'
                          : "Distance search falls back to the land's other shapes or its map point."
                      }
                      confirmLabel={source === SEED_SOURCE ? 'Hide outline' : 'Remove shapes'}
                      onConfirm={async () =>
                        changed(
                          await adminWrites.deleteShapes(land.id, land.version, source),
                          source === SEED_SOURCE ? 'Published outline hidden' : 'Shapes removed',
                        )
                      }
                    />
                  )}
                </Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      )}
      {shapes.data && shapes.data.features.length > 0 ? (
        <Suspense fallback={<Loader role="status" aria-label="Loading map" />}>
          <LandShapesMap shapes={shapes.data} />
        </Suspense>
      ) : (
        <Text size="sm" c="orange">
          No map point or shapes yet: this land isn’t on the map.
        </Text>
      )}
    </Stack>
  );
}

/** Add a public land. */
export function PublicLandNewPage(): JSX.Element {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [error, setError] = useState<unknown>(null);
  return (
    <Stack gap="md">
      <BackLink />
      <AdminPageHeader title="Add a public land" description="Shapes can be uploaded once it is saved." />
      <Paper withBorder radius="md" p={{ base: 'md', sm: 'lg' }}>
        <LandForm
          initialValues={EMPTY_LAND}
          submitLabel="Add public land"
          error={error}
          onSubmit={async (values) => {
            setError(null);
            const stillTheirs = samePageUser();
            try {
              const created = await adminWrites.createLand(landBody(values));
              await refreshAfterWrite(queryClient);
              if (!stillTheirs()) return;
              saved('Public land added');
              await navigate({ to: '/admin/public-lands/$landId', params: { landId: String(created.id) } });
            } catch (err) {
              setError(err);
            }
          }}
        />
      </Paper>
    </Stack>
  );
}
