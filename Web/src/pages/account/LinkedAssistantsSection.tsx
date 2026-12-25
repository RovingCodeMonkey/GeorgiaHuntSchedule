import { Badge, Button, Group, Loader, Paper, Stack, Text } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconRobot } from '@tabler/icons-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type JSX } from 'react';
import type { LinkedAssistantDto, MyAssistantsResponse } from '@ga-hunts/api/rpc';
import { api, unwrap } from '../../api/client';
import { MARKS_KEY } from '../../marks/useMarks';
import { ErrorText, Section } from './shared';

export const ASSISTANTS_QUERY_KEY = ['account', 'assistants'] as const;

const dateFmt = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });

/**
 * Linked AI assistants section on `/account` (Mockup 6).
 * Shows each assistant's host, linked date, last used date, Unlink button,
 * and last change summary with Undo (reporting any skipped marks).
 */
export function LinkedAssistantsSection(): JSX.Element | null {
  const queryClient = useQueryClient();
  const query = useQuery<MyAssistantsResponse>({
    queryKey: ASSISTANTS_QUERY_KEY,
    queryFn: () => unwrap(api.me.assistants.$get()),
  });
  const [error, setError] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  if (query.isPending) {
    return (
      <Section title="Linked assistants">
        <Loader size="sm" />
      </Section>
    );
  }
  if (query.error) {
    return (
      <Section title="Linked assistants">
        <ErrorText message="Could not load linked assistants." />
      </Section>
    );
  }
  if (!query.data.enabled && query.data.assistants.length === 0) {
    return null;
  }

  const refresh = (): Promise<void> => queryClient.invalidateQueries({ queryKey: ASSISTANTS_QUERY_KEY });

  const unlink = async (assistant: LinkedAssistantDto): Promise<void> => {
    setBusyKey(`unlink:${assistant.client_id}`);
    setError(null);
    try {
      await unwrap(api.me.assistants.unlink.$post({ json: { client_id: assistant.client_id } }));
      notifications.show({ message: `Unlinked ${assistant.host}`, color: 'green' });
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not unlink assistant.');
    } finally {
      setBusyKey(null);
    }
  };

  const undo = async (assistant: LinkedAssistantDto): Promise<void> => {
    const change = assistant.last_change;
    if (!change) return;
    setBusyKey(`undo:${String(change.id)}`);
    setError(null);
    try {
      const result = await unwrap(
        api.me.assistants.changes[':changeId'].undo.$post({ param: { changeId: String(change.id) } }),
      );
      const revertedCount = result.reverted.length;
      const skippedNames = result.skipped.map((s) => s.location_name);
      const msg =
        skippedNames.length > 0
          ? `Undid ${String(revertedCount)} hunt${revertedCount === 1 ? '' : 's'}. Left unchanged (edited since): ${skippedNames.join(', ')}.`
          : `Undid ${String(revertedCount)} hunt${revertedCount === 1 ? '' : 's'}.`;
      notifications.show({ message: msg, color: skippedNames.length > 0 ? 'blue' : 'green' });
      await Promise.all([refresh(), queryClient.invalidateQueries({ queryKey: MARKS_KEY })]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not undo that change.');
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <Section
      title="Linked assistants"
      description="AI assistants you’ve allowed to read your saved hunts and free dates."
    >
      <ErrorText message={error} />
      {query.data.assistants.length === 0 ? (
        <Text size="sm" c="dimmed">
          No assistants are linked to your account.
        </Text>
      ) : (
        <Stack gap="sm">
          {query.data.assistants.map((a) => (
            <Paper key={a.client_id} withBorder p="sm" radius="md">
              <Stack gap="xs">
                <Group justify="space-between" wrap="nowrap" align="flex-start">
                  <Group gap="xs" wrap="nowrap" style={{ minWidth: 0 }}>
                    <IconRobot size={18} />
                    <div style={{ minWidth: 0 }}>
                      <Group gap="xs">
                        <Text size="sm" fw={600} truncate>
                          {a.host}
                        </Text>
                        {a.is_localhost && (
                          <Badge size="xs" color="orange" variant="light">
                            Local
                          </Badge>
                        )}
                      </Group>
                      <Text size="xs" c="dimmed">
                        Linked {dateFmt.format(new Date(a.linked_at))}
                        {a.last_used_at
                          ? ` · Last used ${dateFmt.format(new Date(a.last_used_at))}`
                          : ' · Not used yet'}
                      </Text>
                    </div>
                  </Group>
                  <Button
                    size="xs"
                    variant="subtle"
                    color="red"
                    loading={busyKey === `unlink:${a.client_id}`}
                    onClick={() => void unlink(a)}
                  >
                    Unlink
                  </Button>
                </Group>

                {a.last_change && (
                  <Group justify="space-between" wrap="nowrap" pt={4}>
                    <Text size="xs" c="dimmed">
                      Last change: {a.last_change.summary} ({dateFmt.format(new Date(a.last_change.created_at))})
                    </Text>
                    <Button
                      size="xs"
                      variant="default"
                      loading={busyKey === `undo:${String(a.last_change.id)}`}
                      onClick={() => void undo(a)}
                    >
                      Undo
                    </Button>
                  </Group>
                )}
              </Stack>
            </Paper>
          ))}
        </Stack>
      )}
    </Section>
  );
}
