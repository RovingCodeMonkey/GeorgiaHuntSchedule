import { Alert, Anchor, Button, Stack, Text, TextInput } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { schemaResolver, useForm } from '@mantine/form';
import { IconAlertCircle, IconMailCheck } from '@tabler/icons-react';
import { Link } from '@tanstack/react-router';
import { useMemo, useState, type JSX } from 'react';
import { z } from 'zod';
import { authClient } from '../../auth/client';
import { AnchorLink } from '../../components/AnchorLink';
import { authErrorMessage } from '../../auth/messages';
import { CONFIRMED_PATH } from '../../auth/redirect';
import { useMe } from '../../auth/session';
import { userNameSchema } from '../../auth/userName';
import { newPasswordSchema } from '../../auth/password';
import { NewPasswordFields } from '../../components/auth/NewPasswordFields';
import { SocialButtons } from '../../components/auth/SocialButtons';
import { QueryErrorAlert } from '../../components/QueryErrorAlert';
import { countUse } from '../../stats/count';
import { useStatsUrl } from '../../stats/useCountPage';
import { AuthLayout } from './AuthLayout';

/**
 * Self-registration. The route only opens when the server's SIGNUP_MODE is "open" or "approval";
 * the server refuses sign-ups in invite mode whatever this page does.
 */
export function RegisterPage(): JSX.Element {
  const me = useMe();
  useStatsUrl();
  const config = me.data?.config;
  const minLength = config?.minPasswordLength ?? 15;
  const schema = useMemo(
    () =>
      z
        .object({ name: userNameSchema, email: z.email('Enter your email') })
        .and(newPasswordSchema(minLength)),
    [minLength],
  );
  const form = useForm({
    mode: 'uncontrolled',
    initialValues: { name: '', email: '', password: '', confirm: '' },
    validate: schemaResolver(schema, { sync: true }),
  });
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const approval = config?.signupMode === 'approval';

  const submit = async (values: { name: string; email: string; password: string }): Promise<void> => {
    setBusy(true);
    setError(null);
    const { error: err } = await authClient.signUp.email({
      name: values.name.trim(),
      email: values.email,
      password: values.password,
      callbackURL: CONFIRMED_PATH,
    });
    setBusy(false);
    if (err) setError(authErrorMessage(err));
    else {
      setSentTo(values.email);
      countUse((names) => names.ACTIONS.accountCreated);
    }
  };

  const sendAgain = async (email: string): Promise<void> => {
    setBusy(true);
    setError(null);
    const { error: err } = await authClient.sendVerificationEmail({ email, callbackURL: CONFIRMED_PATH });
    setBusy(false);
    if (err) setError(authErrorMessage(err));
    else notifications.show({ color: 'green', message: `We’ve sent it to ${email} again.` });
  };
  const startAgain = (): void => {
    form.reset();
    setError(null);
    setSentTo(null);
  };

  // The same for an address that already has an account, so this page can't be used to find out who has one.
  if (sentTo) {
    return (
      <AuthLayout title="Check your email">
        <Alert color="green" icon={<IconMailCheck size={18} />}>
          We’ve sent a link to {sentTo}. Open it to confirm your email.
          {approval && ' An administrator will then approve your account; we’ll let you know.'}
        </Alert>
        {error && (
          <Alert color="red" icon={<IconAlertCircle size={18} />} role="alert">
            {error}
          </Alert>
        )}
        <Text size="sm" ta="center">
          Didn’t get it?{' '}
          <Anchor
            component="button"
            type="button"
            size="sm"
            underline="always"
            disabled={busy}
            onClick={() => void sendAgain(sentTo)}
          >
            Send it again
          </Anchor>
        </Text>
        <Text size="sm" ta="center">
          Wrong email?{' '}
          <Anchor component="button" type="button" size="sm" underline="always" onClick={startAgain}>
            Start again
          </Anchor>
        </Text>
      </AuthLayout>
    );
  }
  if (me.error) {
    return (
      <AuthLayout title="Create an account">
        <QueryErrorAlert
          title="Could not check sign-in status"
          error={me.error}
          onRetry={() => {
            void me.refetch();
          }}
        />
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title="Create an account"
      description="Mark hunts, plan with friends and keep your search on every device."
    >
      {error && (
        <Alert color="red" icon={<IconAlertCircle size={18} />} role="alert">
          {error}
        </Alert>
      )}
      {config && <SocialButtons config={config} callbackPath="/account" onError={setError} />}
      <form onSubmit={form.onSubmit((v) => void submit(v))}>
        <Stack gap="sm">
          <TextInput label="Name" autoComplete="name" required key={form.key('name')} {...form.getInputProps('name')} />
          <TextInput
            label="Email"
            type="email"
            autoComplete="email"
            required
            key={form.key('email')}
            {...form.getInputProps('email')}
          />
          <NewPasswordFields form={form} minLength={minLength} label="Password" />
          <Button type="submit" loading={busy}>
            Create account
          </Button>
          <Text size="xs" c="dimmed" ta="center">
            By creating an account you accept the{' '}
            <AnchorLink to="/terms" inherit underline="always">
              terms
            </AnchorLink>
            . The{' '}
            <AnchorLink to="/privacy" inherit underline="always">
              privacy page
            </AnchorLink>{' '}
            says what we keep.
          </Text>
        </Stack>
      </form>
      <Text size="sm" ta="center">
        Already have an account?{' '}
        <Anchor component={Link} to="/login" underline="always">
          Sign in
        </Anchor>
      </Text>
    </AuthLayout>
  );
}
