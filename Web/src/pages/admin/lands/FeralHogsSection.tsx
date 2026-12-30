import { Button, Group, List, Paper, SegmentedControl, Stack, Text, TextInput, Title } from '@mantine/core';
import { useQueryClient } from '@tanstack/react-query';
import { useId, useState, type JSX } from 'react';
import { adminWrites, refreshAfterWrite, useLandFeralHogs, type FeralHogsDto } from '../../../admin/api';
import {
  choiceOf,
  evidenceLine,
  HOG_CHOICES,
  hogChangeSummary,
  hogMarksBody,
  hogStatusLabel,
  sectionLabel,
  type HogChoice,
} from '../../../admin/feral-hogs';
import { saved } from '../../../admin/format';
import { isConflict } from '../../../admin/messages';
import { ConfirmButton, ErrorAlert, QueryView } from '../../../admin/ui';
import { samePageUser } from '../../../api/pageUser';
import { can, useMe } from '../../../auth/session';

/**
 * Whether the land (or one of its sections) has feral hogs. Hogs on WMAs and National Forest land
 * may be taken during the other seasons there, so a land with hogs gets hog hunts made from its
 * seasons. Staff's mark wins; without one the booklet's evidence decides.
 */
export function FeralHogsSection({
  landId,
  version,
  onError,
}: {
  readonly landId: number;
  /** The land's version (a write sends it; any land write moves it). */
  readonly version: number;
  readonly onError: (error: unknown) => void;
}): JSX.Element {
  const hogs = useLandFeralHogs(landId);
  const headingId = useId();
  return (
    <Stack gap="sm" component="section" aria-labelledby={headingId}>
      <Stack gap={2}>
        <Title order={2} size="h4" id={headingId}>
          Feral hogs
        </Title>
        <Text size="sm" c="dimmed">
          Hogs may be taken during the other seasons on WMAs and National Forest land, with those seasons’ weapons. A
          land with hogs gets feral hog hunts made from its seasons; refuges keep only their own printed hog hunts.
        </Text>
      </Stack>
      <QueryView query={hogs}>
        {(data) => (
          <HogsPanel key={`${String(version)}-${String(data.version)}`} landId={landId} data={data} onError={onError} />
        )}
      </QueryView>
    </Stack>
  );
}

function HogsPanel({
  landId,
  data,
  onError,
}: {
  readonly landId: number;
  readonly data: FeralHogsDto;
  readonly onError: (error: unknown) => void;
}): JSX.Element {
  const user = useMe().data?.user;
  const queryClient = useQueryClient();
  const canEdit = can(user, { publicLand: ['update'] });
  const [choices, setChoices] = useState<ReadonlyMap<string, HogChoice>>(new Map());
  const [notes, setNotes] = useState<ReadonlyMap<string, string>>(new Map());
  const [error, setError] = useState<unknown>(null);
  const marks = hogMarksBody(data, choices, notes);
  const summary = hogChangeSummary(data, choices);

  const save = async (): Promise<void> => {
    setError(null);
    const stillTheirs = samePageUser();
    try {
      await adminWrites.setFeralHogs(landId, { version: data.version, marks });
      // The land's version moved and its hog hunts were rebuilt.
      await queryClient.invalidateQueries({ queryKey: ['admin', 'public-lands', landId] });
      await refreshAfterWrite(queryClient);
      if (stillTheirs()) saved('Feral hogs saved');
    } catch (err) {
      if (isConflict(err)) onError(err);
      else setError(err);
    }
  };

  return (
    <Paper withBorder radius="md" p={{ base: 'md', sm: 'lg' }}>
      <Stack gap="md">
        {data.sections.map((s) => {
          const choice = choices.get(s.location_name) ?? choiceOf(s);
          return (
            <Stack key={s.location_name} gap={6} role="group" aria-label={sectionLabel(s)}>
              <Group justify="space-between" gap="xs" wrap="wrap">
                <Text size="sm" fw={600}>
                  {sectionLabel(s)}
                </Text>
                <Text size="xs" c="dimmed">
                  {hogStatusLabel(s)} · {s.hog_hunts} hog {s.hog_hunts === 1 ? 'hunt' : 'hunts'}
                </Text>
              </Group>
              <SegmentedControl
                size="xs"
                data={HOG_CHOICES.map((c) => ({ value: c.value, label: c.label }))}
                value={choice}
                disabled={!canEdit}
                aria-label={`Feral hogs: ${sectionLabel(s)}`}
                onChange={(value) => {
                  const next = HOG_CHOICES.find((c) => c.value === value)?.value ?? 'evidence';
                  setChoices((m) => new Map(m).set(s.location_name, next));
                }}
              />
              {choice !== 'evidence' && (
                <TextInput
                  size="xs"
                  label="Note"
                  placeholder="How staff know (optional)"
                  readOnly={!canEdit}
                  maxLength={500}
                  value={notes.get(s.location_name) ?? s.mark?.note ?? ''}
                  onChange={(e) => {
                    const next = e.currentTarget.value;
                    setNotes((m) => new Map(m).set(s.location_name, next));
                  }}
                />
              )}
              {s.mark?.updated_by && (
                <Text size="xs" c="dimmed">
                  Set by {s.mark.updated_by}
                </Text>
              )}
            </Stack>
          );
        })}
        <Stack gap={4}>
          <Text size="sm" fw={600}>
            Booklet evidence
          </Text>
          {data.evidence.length === 0 ? (
            <Text size="sm" c="dimmed">
              No booklet line says this land has hogs.
            </Text>
          ) : (
            <List size="sm" spacing={2}>
              {data.evidence.slice(0, 5).map((e) => (
                <List.Item key={`${String(e.season_start_year)}-${e.location_name}-${String(e.page)}-${e.text}`}>
                  {evidenceLine(e)}
                </List.Item>
              ))}
            </List>
          )}
        </Stack>
        <ErrorAlert error={error} />
        {canEdit && (
          <Stack gap={6}>
            {summary.text && (
              <Text size="sm" role="status">
                {summary.text}
              </Text>
            )}
            <Group>
              {summary.confirm ? (
                <ConfirmButton
                  label="Save feral hogs"
                  color="orange"
                  title="Remove hog hunts people have marked?"
                  message={`${summary.text ?? ''}. People who marked them lose those marks.`}
                  confirmLabel="Save"
                  onConfirm={save}
                />
              ) : (
                <Button disabled={marks.length === 0} onClick={() => void save()}>
                  Save feral hogs
                </Button>
              )}
            </Group>
          </Stack>
        )}
      </Stack>
    </Paper>
  );
}
