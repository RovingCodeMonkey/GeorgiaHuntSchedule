import { ActionIcon, Button, Group, Loader, Stack, Text, TextInput, Tooltip } from '@mantine/core';
import { IconFingerprint, IconTrash } from '@tabler/icons-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type JSX } from 'react';
import { authClient } from '../../auth/client';
import { useRefreshMe } from '../../auth/session';
import { authData, defaultPasskeyName, passkeysQueryKey, runAction } from './account-data';
import { ErrorText, Section } from './shared';

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });

/** Passkeys: sign in with Face ID, a fingerprint or a security key. Each one also counts as MFA. */
export function PasskeysSection(): JSX.Element {
  const queryClient = useQueryClient();
  const refreshMe = useRefreshMe();
  const passkeys = useQuery({
    queryKey: passkeysQueryKey,
    queryFn: () => authData(authClient.passkey.listUserPasskeys()),
  });
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const changed = async (): Promise<void> => {
    await queryClient.invalidateQueries({ queryKey: passkeysQueryKey });
    await refreshMe();
  };

  const add = async (): Promise<void> => {
    setBusy(true);
    const label = name.trim() || defaultPasskeyName();
    const message = await runAction(() => authClient.passkey.addPasskey({ name: label }), 'Passkey added');
    // Cancelling the browser prompt is not an error worth showing.
    setError(message === null || isCancelled(message) ? null : message);
    if (!message) setName('');
    await changed();
    setBusy(false);
  };

  const remove = async (id: string): Promise<void> => {
    setError(await runAction(() => authClient.passkey.deletePasskey({ id }), 'Passkey removed'));
    await changed();
  };

  return (
    <Section
      title="Passkeys"
      description="Sign in with your face, fingerprint, phone or security key instead of a password. A passkey also protects the admin area."
    >
      <ErrorText message={error} />
      {passkeys.isPending && <Loader size="sm" />}
      {passkeys.error && <ErrorText message={passkeys.error.message} />}
      {passkeys.data?.length === 0 && (
        <Text size="sm" c="dimmed">
          No passkeys yet.
        </Text>
      )}
      <Stack gap="xs">
        {passkeys.data?.map((p) => (
          <Group key={p.id} justify="space-between" wrap="nowrap">
            <Group gap="xs" wrap="nowrap">
              <IconFingerprint size={18} />
              <div>
                <Text size="sm">{p.name ?? 'Passkey'}</Text>
                <Text size="xs" c="dimmed">
                  Added {dateFormat.format(new Date(p.createdAt))}
                </Text>
              </div>
            </Group>
            <Tooltip label="Remove passkey">
              <ActionIcon
                variant="subtle"
                color="red"
                aria-label={`Remove ${p.name ?? 'passkey'}`}
                onClick={() => void remove(p.id)}
              >
                <IconTrash size={16} />
              </ActionIcon>
            </Tooltip>
          </Group>
        ))}
      </Stack>
      <Group align="flex-end" gap="sm">
        <TextInput
          label="Name for a new passkey"
          placeholder={defaultPasskeyName()}
          value={name}
          onChange={(e) => {
            setName(e.currentTarget.value);
          }}
          style={{ flex: 1, minWidth: 200 }}
        />
        <Button leftSection={<IconFingerprint size={16} />} loading={busy} onClick={() => void add()}>
          Add a passkey
        </Button>
      </Group>
    </Section>
  );
}

function isCancelled(message: string): boolean {
  const m = message.toLowerCase();
  return m.includes('cancel') || m.includes('abort') || m.includes('not allowed');
}
