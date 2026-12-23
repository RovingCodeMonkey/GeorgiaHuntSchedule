import '@mantine/core/styles/PasswordInput.layer.css';
import { Anchor, Button, PasswordInput, Stack, Text } from '@mantine/core';
import { schemaResolver, useForm } from '@mantine/form';
import { Link } from '@tanstack/react-router';
import { useMemo, useState, type JSX } from 'react';
import { z } from 'zod';
import { authClient } from '../../auth/client';
import { newPasswordSchema } from '../../auth/password';
import { NewPasswordFields } from '../../components/auth/NewPasswordFields';
import { runAction } from './account-data';
import { ErrorText, Section } from './shared';

export function PasswordSection({
  hasPassword,
  minLength,
}: {
  readonly hasPassword: boolean;
  readonly minLength: number;
}): JSX.Element {
  const schema = useMemo(
    () => z.object({ current: z.string().min(1, 'Enter your current password') }).and(newPasswordSchema(minLength)),
    [minLength],
  );
  const form = useForm({
    mode: 'uncontrolled',
    initialValues: { current: '', password: '', confirm: '' },
    validate: schemaResolver(schema, { sync: true }),
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!hasPassword) {
    return (
      <Section title="Password">
        <Text size="sm">
          You sign in with Google or Microsoft, so you have no password here. To add one, use{' '}
          <Anchor component={Link} to="/forgot-password">
            Forgot your password
          </Anchor>{' '}
          with your email address.
        </Text>
      </Section>
    );
  }

  const submit = async (v: { current: string; password: string }): Promise<void> => {
    setBusy(true);
    const message = await runAction(
      () =>
        authClient.changePassword({ currentPassword: v.current, newPassword: v.password, revokeOtherSessions: true }),
      'Password changed. Other devices were signed out.',
    );
    setError(message);
    if (!message) form.reset();
    setBusy(false);
  };

  return (
    <Section title="Password" description="Changing your password signs you out on your other devices.">
      <ErrorText message={error} />
      <form onSubmit={form.onSubmit((v) => void submit(v))}>
        <Stack gap="sm" maw={420}>
          <PasswordInput
            label="Current password"
            autoComplete="current-password"
            required
            key={form.key('current')}
            {...form.getInputProps('current')}
          />
          <NewPasswordFields form={form} minLength={minLength} />
          <div>
            <Button type="submit" loading={busy}>
              Change password
            </Button>
          </div>
        </Stack>
      </form>
    </Section>
  );
}
