import {
  Anchor,
  Badge,
  Button,
  Checkbox,
  Group,
  Paper,
  SimpleGrid,
  Stack,
  Text,
  TextInput,
  Title,
} from '@mantine/core';
import { schemaResolver, useForm } from '@mantine/form';
import { IconPencil } from '@tabler/icons-react';
import { useQueryClient } from '@tanstack/react-query';
import { useId, useState, type JSX } from 'react';
import {
  amenitiesBody,
  amenitiesFormSchema,
  amenitiesLabel,
  amenitiesValues,
  setByLabel,
  type AmenitiesFormValues,
} from '../../../admin/amenities';
import { adminWrites, refreshAfterWrite, useLandAmenities, type LandAmenities } from '../../../admin/api';
import { saved } from '../../../admin/format';
import { isConflict } from '../../../admin/messages';
import { ConfirmButton, ErrorAlert, QueryView } from '../../../admin/ui';
import { samePageUser } from '../../../api/pageUser';
import { can, useMe } from '../../../auth/session';

/**
 * DNR's camping, ADA access, boat ramp and links for the land (its property layer), and staff's own
 * values when DNR's are wrong. Staff's values replace DNR's for this land, and a new fetch from DNR
 * never changes them; "Use DNR's values" goes back.
 */
export function AmenitiesSection({
  landId,
  version,
  onError,
}: {
  readonly landId: number;
  /** The land's version (a write sends it; any land write moves it). */
  readonly version: number;
  readonly onError: (error: unknown) => void;
}): JSX.Element {
  const amenities = useLandAmenities(landId);
  const headingId = useId();
  return (
    <Stack gap="sm" component="section" aria-labelledby={headingId}>
      <Stack gap={2}>
        <Title order={2} size="h4" id={headingId}>
          Amenities
        </Title>
        <Text size="sm" c="dimmed">
          From DNR’s property list (the area page’s Camping, ADA access and Boat ramp, and DNR’s page). Set them here
          when DNR’s are wrong: a new fetch from DNR never changes staff’s values.
        </Text>
      </Stack>
      <QueryView query={amenities}>
        {(data) => <AmenitiesPanel key={version} landId={landId} version={version} data={data} onError={onError} />}
      </QueryView>
    </Stack>
  );
}

function AmenitiesPanel({
  landId,
  version,
  data,
  onError,
}: {
  readonly landId: number;
  readonly version: number;
  readonly data: LandAmenities;
  readonly onError: (error: unknown) => void;
}): JSX.Element {
  const user = useMe().data?.user;
  const queryClient = useQueryClient();
  const canEdit = can(user, { publicLand: ['update'] });
  const [editing, setEditing] = useState(data.staff !== null);
  const [error, setError] = useState<unknown>(null);
  const form = useForm<AmenitiesFormValues>({
    initialValues: amenitiesValues(data.staff, data.dnr),
    validate: schemaResolver(amenitiesFormSchema, { sync: true }),
  });

  const write = async (values: AmenitiesFormValues | null, message: string): Promise<void> => {
    setError(null);
    const stillTheirs = samePageUser();
    try {
      await adminWrites.setAmenities(landId, version, values === null ? null : amenitiesBody(values));
      // The land's version moved: reload it and its amenities.
      await queryClient.invalidateQueries({ queryKey: ['admin', 'public-lands', landId] });
      await refreshAfterWrite(queryClient);
      if (stillTheirs()) saved(message);
    } catch (err) {
      // A stale version shows the page's "changed while you were editing" alert.
      if (isConflict(err)) onError(err);
      else setError(err);
    }
  };

  return (
    <Paper withBorder radius="md" p={{ base: 'md', sm: 'lg' }}>
      <Stack gap="sm">
        <Group gap="xs" wrap="wrap">
          <Text size="sm" fw={600}>
            DNR:
          </Text>
          {data.dnr ? (
            <>
              <Text size="sm">{amenitiesLabel(data.dnr)}</Text>
              {data.dnr.dnr_url && (
                <Anchor href={data.dnr.dnr_url} target="_blank" rel="noreferrer" size="sm">
                  DNR page
                </Anchor>
              )}
              <Text size="xs" c="dimmed">
                ({data.dnr.source_names.join('; ')})
              </Text>
            </>
          ) : (
            <Text size="sm" c="dimmed">
              DNR doesn’t list this land.
            </Text>
          )}
        </Group>
        {data.staff && (
          <Group gap="xs">
            <Badge variant="light" color="violet">
              Set by staff
            </Badge>
            <Text size="xs" c="dimmed">
              {setByLabel(data.staff)}
            </Text>
          </Group>
        )}
        {!editing ? (
          canEdit && (
            <Group>
              <Button
                variant="light"
                leftSection={<IconPencil size={16} />}
                onClick={() => {
                  setEditing(true);
                }}
              >
                Set by staff…
              </Button>
            </Group>
          )
        ) : (
          <form onSubmit={form.onSubmit((values) => void write(values, 'Amenities saved'))}>
            <Stack gap="sm">
              <Group gap="lg">
                <Checkbox
                  label="Camping"
                  disabled={!canEdit}
                  {...form.getInputProps('camping', { type: 'checkbox' })}
                />
                <Checkbox label="ADA access" disabled={!canEdit} {...form.getInputProps('ada', { type: 'checkbox' })} />
                <Checkbox
                  label="Boat ramp"
                  disabled={!canEdit}
                  {...form.getInputProps('boat_ramp', { type: 'checkbox' })}
                />
              </Group>
              <SimpleGrid cols={{ base: 1, sm: 2 }}>
                <TextInput
                  label="DNR page"
                  placeholder="https://…"
                  readOnly={!canEdit}
                  {...form.getInputProps('dnr_url')}
                />
                <TextInput
                  label="Nearby lodging"
                  placeholder="https://…"
                  readOnly={!canEdit}
                  {...form.getInputProps('lodging_url')}
                />
              </SimpleGrid>
              <ErrorAlert error={error} />
              {canEdit && (
                <Group>
                  <Button type="submit">Save amenities</Button>
                  {data.staff ? (
                    <ConfirmButton
                      label="Use DNR’s values"
                      title="Use DNR’s values?"
                      message="Staff’s values for this land are dropped; the area page shows DNR’s again."
                      confirmLabel="Use DNR’s values"
                      onConfirm={() => write(null, 'Using DNR’s values')}
                    />
                  ) : (
                    <Button
                      variant="subtle"
                      onClick={() => {
                        setEditing(false);
                      }}
                    >
                      Cancel
                    </Button>
                  )}
                </Group>
              )}
            </Stack>
          </form>
        )}
      </Stack>
    </Paper>
  );
}
