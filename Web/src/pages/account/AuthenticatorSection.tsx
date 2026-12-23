import '@mantine/core/styles/Code.layer.css';
import '@mantine/core/styles/Image.layer.css';
import '@mantine/core/styles/PasswordInput.layer.css';
import {
  Badge,
  Button,
  Code,
  CopyButton,
  Group,
  Image,
  PasswordInput,
  SimpleGrid,
  Stack,
  Text,
  TextInput,
} from '@mantine/core';
import { IconCheck, IconCopy, IconDownload } from '@tabler/icons-react';
import { useEffect, useRef, useState, type JSX } from 'react';
import { renderSVG } from 'uqr';
import { saveBlob } from '../../api/download';
import { authClient } from '../../auth/client';
import { authErrorMessage } from '../../auth/messages';
import { useRefreshMe, type MeUser } from '../../auth/session';
import { runAction } from './account-data';
import { ErrorText, Section } from './shared';

type Stage =
  | { kind: 'idle' }
  | { kind: 'scan'; totpURI: string; backupCodes: readonly string[] }
  | { kind: 'codes'; backupCodes: readonly string[] };

/**
 * Authenticator app (TOTP) with backup codes. `hasPassword`: Better Auth asks for the password
 * to turn it on or off when the account has one. The buttons never wait silently for it: pressed
 * with the box empty, they say so and focus the box. `focusPassword`: focus the box on arrival
 * (staff sent here to set up the app).
 */
export function AuthenticatorSection({
  user,
  hasPassword,
  focusPassword = false,
}: {
  readonly user: MeUser;
  readonly hasPassword: boolean;
  readonly focusPassword?: boolean;
}): JSX.Element {
  const refreshMe = useRefreshMe();
  const [stage, setStage] = useState<Stage>({ kind: 'idle' });
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!focusPassword) return;
    passwordRef.current?.scrollIntoView({ block: 'center' });
    passwordRef.current?.focus({ preventScroll: true });
  }, [focusPassword]);

  /** Runs `action` once the password Better Auth needs is typed; until then asks for it and sends nothing. */
  const withPassword = (action: () => Promise<void>) => (): void => {
    if (hasPassword && password === '') {
      setPasswordError('Enter your password first');
      passwordRef.current?.focus();
      return;
    }
    void action();
  };

  const withBusy = async (action: () => Promise<void>): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } finally {
      setBusy(false);
    }
  };

  const start = (): Promise<void> =>
    withBusy(async () => {
      const { data, error: err } = await authClient.twoFactor.enable(hasPassword ? { password } : {});
      if (err) {
        setError(authErrorMessage(err));
        return;
      }
      if (data.method !== 'totp') return; // email codes aren't offered
      setPassword('');
      setStage({ kind: 'scan', totpURI: data.totpURI, backupCodes: data.backupCodes });
    });

  const confirm = (backupCodes: readonly string[]): Promise<void> =>
    withBusy(async () => {
      const message = await runAction(
        () => authClient.twoFactor.verifyTotp({ code: code.replace(/\s+/g, '') }),
        'Authenticator app turned on',
      );
      if (message) {
        setError(message);
        return;
      }
      setCode('');
      setStage({ kind: 'codes', backupCodes });
      await refreshMe();
    });

  const turnOff = (): Promise<void> =>
    withBusy(async () => {
      const message = await runAction(
        () => authClient.twoFactor.disable(hasPassword ? { password } : {}),
        'Authenticator app turned off',
      );
      setError(message);
      if (!message) setPassword('');
      await refreshMe();
    });

  const newCodes = (): Promise<void> =>
    withBusy(async () => {
      const { data, error: err } = await authClient.twoFactor.generateBackupCodes(hasPassword ? { password } : {});
      if (err) {
        setError(authErrorMessage(err));
        return;
      }
      setPassword('');
      setStage({ kind: 'codes', backupCodes: data.backupCodes });
    });

  const passwordField = hasPassword && (
    <PasswordInput
      ref={passwordRef}
      label={user.twoFactorEnabled ? 'Your password (to change the app)' : 'Your password (to turn the app on)'}
      autoComplete="current-password"
      value={password}
      error={passwordError}
      onChange={(e) => {
        setPassword(e.currentTarget.value);
        setPasswordError(null);
      }}
    />
  );

  return (
    <Section
      title="Authenticator app"
      description="After your password, enter a 6-digit code from an app such as Google Authenticator, Microsoft Authenticator or 1Password."
    >
      <Group gap="xs">
        <Text size="sm">Status:</Text>
        {user.twoFactorEnabled ? <Badge color="green">On</Badge> : <Badge color="gray">Off</Badge>}
      </Group>
      <ErrorText message={error} />

      {stage.kind === 'scan' && (
        <Stack gap="sm">
          <Text size="sm">1. Scan this code with your authenticator app.</Text>
          <Image
            src={`data:image/svg+xml;utf8,${encodeURIComponent(renderSVG(stage.totpURI))}`}
            alt="QR code for your authenticator app"
            w={200}
            h={200}
            bg="white"
            p={8}
            radius="sm"
          />
          <Text size="xs" c="dimmed">
            Can’t scan? Enter this key instead: <Code>{new URL(stage.totpURI).searchParams.get('secret')}</Code>
          </Text>
          <Group align="flex-end" gap="sm">
            <TextInput
              label="2. Enter the 6-digit code it shows"
              autoComplete="one-time-code"
              inputMode="numeric"
              value={code}
              onChange={(e) => {
                setCode(e.currentTarget.value);
              }}
              style={{ flex: 1, minWidth: 200 }}
            />
            <Button loading={busy} onClick={() => void confirm(stage.backupCodes)}>
              Turn on
            </Button>
          </Group>
        </Stack>
      )}

      {stage.kind === 'codes' && (
        <BackupCodes
          codes={stage.backupCodes}
          onDone={() => {
            setStage({ kind: 'idle' });
          }}
        />
      )}

      {stage.kind === 'idle' && !user.twoFactorEnabled && (
        <Stack gap="sm">
          {passwordField}
          <Group>
            <Button loading={busy} onClick={withPassword(start)}>
              Set up an authenticator app
            </Button>
          </Group>
        </Stack>
      )}

      {stage.kind === 'idle' && user.twoFactorEnabled && (
        <Stack gap="sm">
          {passwordField}
          <Group>
            <Button variant="default" loading={busy} onClick={withPassword(newCodes)}>
              New backup codes
            </Button>
            <Button variant="default" color="red" loading={busy} onClick={withPassword(turnOff)}>
              Turn off
            </Button>
          </Group>
        </Stack>
      )}
    </Section>
  );
}

function BackupCodes({
  codes,
  onDone,
}: {
  readonly codes: readonly string[];
  readonly onDone: () => void;
}): JSX.Element {
  const text = codes.join('\n');
  const download = (): void => {
    saveBlob(
      new Blob([`Georgia Hunts backup codes\n\n${text}\n`], { type: 'text/plain' }),
      'georgia-hunts-backup-codes.txt',
    );
  };
  return (
    <Stack gap="sm">
      <Text size="sm" fw={500}>
        Save these backup codes somewhere safe. Each works once if you lose your phone. They won’t be shown again.
      </Text>
      <SimpleGrid cols={2} spacing={4} maw={320}>
        {codes.map((c) => (
          <Code key={c}>{c}</Code>
        ))}
      </SimpleGrid>
      <Group>
        <CopyButton value={text}>
          {({ copied, copy }) => (
            <Button
              variant="default"
              leftSection={copied ? <IconCheck size={16} /> : <IconCopy size={16} />}
              onClick={copy}
            >
              {copied ? 'Copied' : 'Copy'}
            </Button>
          )}
        </CopyButton>
        <Button variant="default" leftSection={<IconDownload size={16} />} onClick={download}>
          Download
        </Button>
        <Button onClick={onDone}>I’ve saved them</Button>
      </Group>
    </Stack>
  );
}
