import { Alert, Anchor, Button, Stack, Text, TextInput } from '@mantine/core';
import { schemaResolver, useForm } from '@mantine/form';
import { IconAlertCircle, IconMailCheck } from '@tabler/icons-react';
import { Link } from '@tanstack/react-router';
import { useState, type JSX } from 'react';
import { z } from 'zod';
import { authClient } from '../../auth/client';
import { authErrorMessage } from '../../auth/messages';
import { AuthLayout } from './AuthLayout';

const schema = z.object({ email: z.email('Enter your email address') });

export function ForgotPasswordPage(): JSX.Element {
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const form = useForm({
    mode: 'uncontrolled',
    initialValues: { email: '' },
    validate: schemaResolver(schema, { sync: true }),
  });

  const submit = async ({ email }: z.infer<typeof schema>): Promise<void> => {
    setBusy(true);
    setError(null);
    const { error: err } = await authClient.requestPasswordReset({ email, redirectTo: '/reset-password' });
    setBusy(false);
    // The answer is the same whether or not the account exists (no account discovery).
    if (err && err.status !== 404) setError(authErrorMessage(err));
    else setSentTo(email);
  };

  if (sentTo) {
    return (
      <AuthLayout title="Check your email">
        <Alert color="green" icon={<IconMailCheck size={18} />}>
          If there is an account for {sentTo}, we’ve sent it a link to choose a new password. The link works once and
          expires in 1 hour.
        </Alert>
        <Anchor component={Link} to="/login" size="sm">
          Back to sign in
        </Anchor>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title="Forgot your password?" description="We’ll email you a link to choose a new one.">
      {error && (
        <Alert color="red" icon={<IconAlertCircle size={18} />} role="alert">
          {error}
        </Alert>
      )}
      <form onSubmit={form.onSubmit((v) => void submit(v))}>
        <Stack gap="sm">
          <TextInput
            label="Email"
            type="email"
            autoComplete="username"
            required
            key={form.key('email')}
            {...form.getInputProps('email')}
          />
          <Button type="submit" loading={busy}>
            Send the link
          </Button>
        </Stack>
      </form>
      <Text size="sm">
        <Anchor component={Link} to="/login">
          Back to sign in
        </Anchor>
      </Text>
    </AuthLayout>
  );
}
