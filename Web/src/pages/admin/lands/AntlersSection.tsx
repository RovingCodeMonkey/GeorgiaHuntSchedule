import '@mantine/core/styles/NumberInput.layer.css';
import {
  Badge,
  Button,
  Checkbox,
  Group,
  NumberInput,
  Paper,
  Select,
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
import { setByLabel } from '../../../admin/amenities';
import {
  antlersBody,
  antlersFormSchema,
  antlersValues,
  effectLabel,
  formEighths,
  METHOD_CHOICES,
  valueLabel,
  type AntlersFormValues,
} from '../../../admin/antlers';
import { adminWrites, refreshAfterWrite, useLandAntlers, type LandAntlersDto } from '../../../admin/api';
import { saved, whenLabel } from '../../../admin/format';
import { isConflict } from '../../../admin/messages';
import { ConfirmButton, ErrorAlert, QueryView } from '../../../admin/ui';
import { samePageUser } from '../../../api/pageUser';
import { can, useMe } from '../../../auth/session';

const EIGHTHS = Array.from({ length: 8 }, (_, n) => ({ value: String(n), label: `${String(n)}/8` }));

/**
 * The land's best buck on record: what the imported list says (or the app works out), and staff's own
 * score when that is wrong. A new list asks before it replaces staff's score.
 */
export function AntlersSection({
  landId,
  onError,
}: {
  readonly landId: number;
  readonly onError: (error: unknown) => void;
}): JSX.Element {
  const antlers = useLandAntlers(landId);
  const headingId = useId();
  return (
    <Stack gap="sm" component="section" aria-labelledby={headingId}>
      <Stack gap={2}>
        <Title order={2} size="h4" id={headingId}>
          Trophy antlers
        </Title>
        <Text size="sm" c="dimmed">
          The best buck on record here. Set it when the list’s score is too high or too low; a new list asks before it
          replaces staff’s score. It shows on hunt cards and the area page, and the two Trophy sorts use it.
        </Text>
      </Stack>
      <QueryView query={antlers}>
        {/* A new list moves the score without the land's version, so the form starts again on either. */}
        {(data) => (
          <AntlersPanel
            key={JSON.stringify([data.version, data.listed, data.calculated])}
            landId={landId}
            data={data}
            onError={onError}
          />
        )}
      </QueryView>
    </Stack>
  );
}

function AntlersPanel({
  landId,
  data,
  onError,
}: {
  readonly landId: number;
  readonly data: LandAntlersDto;
  readonly onError: (error: unknown) => void;
}): JSX.Element {
  const user = useMe().data?.user;
  const queryClient = useQueryClient();
  const canEdit = can(user, { publicLand: ['update'] });
  const [editing, setEditing] = useState(data.staff !== null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const form = useForm<AntlersFormValues>({
    initialValues: antlersValues(data),
    validate: schemaResolver(antlersFormSchema(data.limits), { sync: true }),
  });
  const { listed, calculated, staff } = data;
  // Without staff's score, a parent area's buck beats an estimate in the list: only a scored row is sure to win.
  const toList = listed?.kind === 'scored';

  const write = async (values: AntlersFormValues | null, message: string): Promise<void> => {
    const body = values === null ? null : antlersBody(values);
    if (values !== null && body === null) return;
    setBusy(true);
    setError(null);
    const stillTheirs = samePageUser();
    try {
      await adminWrites.setAntlers(landId, data.version, body);
      // The land's version moved: reload it and its score.
      await queryClient.invalidateQueries({ queryKey: ['admin', 'public-lands', landId] });
      await refreshAfterWrite(queryClient);
      if (stillTheirs()) saved(message);
    } catch (err) {
      // A stale version shows the page's "changed while you were editing" alert.
      if (isConflict(err)) onError(err);
      else setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Paper withBorder radius="md" p={{ base: 'md', sm: 'lg' }}>
      <Stack gap="sm">
        <Group gap="xs" wrap="wrap">
          <Text size="sm" fw={600}>
            Imported list:
          </Text>
          <Text size="sm" c={listed ? undefined : 'dimmed'}>
            {listed ? valueLabel(listed) : 'No score for this area'}
          </Text>
          {listed && (
            <Text size="xs" c="dimmed">
              ({listed.sourceName}
              {data.listedAt && `; list of ${whenLabel(data.listedAt)}`})
            </Text>
          )}
        </Group>
        {calculated && listed?.kind !== 'scored' && (
          <Group gap="xs" wrap="wrap">
            <Text size="sm" fw={600}>
              {calculated.kind === 'parent' ? `From ${calculated.sourceName ?? 'its parent area'}:` : 'Our estimate:'}
            </Text>
            <Text size="sm">
              {valueLabel({ ...calculated, kind: calculated.kind === 'parent' ? 'scored' : 'estimate' })}
            </Text>
          </Group>
        )}
        {staff && (
          <Group gap="xs">
            <Badge variant="light" color="violet">
              Set by staff
            </Badge>
            <Text size="xs" c="dimmed">
              {setByLabel({ updated_at: staff.updatedAt, updated_by: staff.updatedBy })}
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
                Set a score…
              </Button>
            </Group>
          )
        ) : (
          <form noValidate onSubmit={form.onSubmit((values) => void write(values, 'Score saved'))}>
            <fieldset disabled={!canEdit} style={{ border: 0, padding: 0, margin: 0 }}>
              <Stack gap="sm">
                <SimpleGrid cols={{ base: 2, md: 4 }}>
                  <NumberInput
                    label="Score (inches)"
                    withAsterisk
                    allowDecimal={false}
                    allowNegative={false}
                    {...form.getInputProps('inches')}
                  />
                  <Select label="Eighths" data={EIGHTHS} allowDeselect={false} {...form.getInputProps('eighths')} />
                  <Select
                    label="What it is"
                    data={[
                      { value: 'scored', label: 'Scored buck' },
                      { value: 'estimate', label: 'Estimate' },
                    ]}
                    allowDeselect={false}
                    {...form.getInputProps('kind')}
                  />
                  <Select
                    label="Taken with"
                    data={METHOD_CHOICES}
                    allowDeselect={false}
                    {...form.getInputProps('method')}
                  />
                </SimpleGrid>
                <Checkbox label="Non-typical rack" {...form.getInputProps('non_typical', { type: 'checkbox' })} />
                <TextInput label="Why (staff only)" withAsterisk maxLength={500} {...form.getInputProps('reason')} />
                <Text size="sm" c="dimmed">
                  {effectLabel(data, formEighths(form.values))}
                </Text>
                <ErrorAlert error={error} />
                {canEdit && (
                  <Group>
                    <Button type="submit" loading={busy}>
                      Save score
                    </Button>
                    {staff ? (
                      <ConfirmButton
                        label={toList ? 'Use the list’s score' : 'Remove staff’s score'}
                        title={toList ? 'Use the list’s score?' : 'Remove staff’s score?'}
                        message={
                          toList
                            ? 'Staff’s score for this land is dropped. It stays in Change history.'
                            : 'The list has no scored buck here, so the site uses the parent area’s score or an estimate. Staff’s score stays in Change history.'
                        }
                        confirmLabel={toList ? 'Use the list’s score' : 'Remove staff’s score'}
                        onConfirm={() => write(null, toList ? 'Using the list’s score' : 'Staff’s score removed')}
                      />
                    ) : (
                      <Button
                        variant="subtle"
                        onClick={() => {
                          form.reset();
                          setEditing(false);
                        }}
                      >
                        Cancel
                      </Button>
                    )}
                  </Group>
                )}
              </Stack>
            </fieldset>
          </form>
        )}
      </Stack>
    </Paper>
  );
}
