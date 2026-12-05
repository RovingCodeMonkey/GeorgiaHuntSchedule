import { Alert, Anchor, Button, Group, Stack, Text, TextInput } from '@mantine/core';
import { IconShieldLock } from '@tabler/icons-react';
import { useState, type JSX } from 'react';
import { authClient } from '../../auth/client';
import { useRefreshMe } from '../../auth/session';
import { runAction } from './account-data';
import { ErrorText } from './shared';

/**
 * Staff who signed in with Google or Microsoft (or before the authenticator app was required for
 * every sign-in) confirm this sign-in with a code before the admin area. The server checks it on
 * every admin request; this only offers the step.
 */
export function ConfirmMfaSection({
  asked,
  onConfirmed,
}: {
  /** The admin area sent the user here (shown more strongly). */
  readonly asked: boolean;
  readonly onConfirmed: () => void;
}): JSX.Element {
  const refreshMe = useRefreshMe();
  const [code, setCode] = useState('');
  const [backup, setBackup] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const confirm = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      const value = code.replace(/\s+/g, '');
      const message = await runAction(
        () =>
          backup
            ? authClient.twoFactor.verifyBackupCode({ code: value })
            : authClient.twoFactor.verifyTotp({ code: value }),
        'Sign-in confirmed',
      );
      if (message) {
        setError(message);
        return;
      }
      setCode('');
      await refreshMe();
      onConfirmed();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Alert color={asked ? 'orange' : 'blue'} icon={<IconShieldLock size={18} />} title="Confirm it’s you">
      <Stack gap="sm">
        <Text size="sm">
          You signed in without your authenticator app. Enter a code from it to open the admin area.
        </Text>
        <ErrorText message={error} />
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void confirm();
          }}
        >
          <Group align="flex-end" gap="sm">
            <TextInput
              label={backup ? 'Backup code' : '6-digit code'}
              autoComplete="one-time-code"
              inputMode={backup ? 'text' : 'numeric'}
              value={code}
              onChange={(e) => {
                setCode(e.currentTarget.value);
              }}
              style={{ flex: 1, minWidth: 200 }}
            />
            <Button type="submit" loading={busy} disabled={code.trim() === ''}>
              Confirm
            </Button>
          </Group>
        </form>
        <Anchor
          component="button"
          type="button"
          size="sm"
          onClick={() => {
            setBackup((b) => !b);
            setCode('');
            setError(null);
          }}
        >
          {backup ? 'Use a code from the app instead' : 'Use a backup code instead'}
        </Anchor>
      </Stack>
    </Alert>
  );
}
