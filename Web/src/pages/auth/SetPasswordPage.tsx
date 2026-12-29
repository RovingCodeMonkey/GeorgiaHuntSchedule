import { Alert, Button, Divider, Group, Loader, Stack, Text } from '@mantine/core';
import { schemaResolver, useForm } from '@mantine/form';
import { IconAlertCircle } from '@tabler/icons-react';
import { getRouteApi, useNavigate } from '@tanstack/react-router';
import { useMemo, useState, type JSX } from 'react';
import { authClient } from '../../auth/client';
import { authErrorMessage } from '../../auth/messages';
import { useMe } from '../../auth/session';
import { newPasswordSchema, type NewPasswordValues } from '../../auth/password';
import { AnchorLink } from '../../components/AnchorLink';
import { NewPasswordFields } from '../../components/auth/NewPasswordFields';
import { SocialButtons } from '../../components/auth/SocialButtons';
import { QueryErrorAlert } from '../../components/QueryErrorAlert';
import { AuthLayout } from './AuthLayout';

const resetRoute = getRouteApi('/reset-password');
const inviteRoute = getRouteApi('/accept-invite');

/** From the "reset your password" email. */
export function ResetPasswordPage(): JSX.Element {
  const { token } = resetRoute.useSearch();
  return <SetPassword token={token} invite={false} />;
}

/** From the invitation email: choose a password, or continue with Google/Microsoft. */
export function AcceptInvitePage(): JSX.Element {
  const { token } = inviteRoute.useSearch();
  return <SetPassword token={token} invite />;
}

function SetPassword({ token, invite }: { readonly token: string | undefined; readonly invite: boolean }): JSX.Element {
  const navigate = useNavigate();
  const me = useMe();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const minLength = me.data?.config.minPasswordLength ?? 15;
  const schema = useMemo(() => newPasswordSchema(minLength), [minLength]);
  const form = useForm<NewPasswordValues>({
    mode: 'uncontrolled',
    initialValues: { password: '', confirm: '' },
    validate: schemaResolver(schema, { sync: true }),
  });

  const title = invite ? 'Welcome! Set up your account' : 'Choose a new password';

  if (!token) {
    return (
      <AuthLayout title={title}>
        <Alert color="red" icon={<IconAlertCircle size={18} />}>
          This link is incomplete. Open it again from your email, or{' '}
          {invite ? (
            'ask an administrator for a new invitation'
          ) : (
            <AnchorLink to="/forgot-password" inherit underline="always">
              ask for a new one
            </AnchorLink>
          )}
          .
        </Alert>
      </AuthLayout>
    );
  }
  if (me.isPending) {
    return (
      <AuthLayout title={title}>
        <Group justify="center">
          <Loader size="sm" />
        </Group>
      </AuthLayout>
    );
  }
  if (me.error) {
    return (
      <AuthLayout title={title}>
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

  const submit = async ({ password }: NewPasswordValues): Promise<void> => {
    setBusy(true);
    setError(null);
    const { error: err } = await authClient.resetPassword({ newPassword: password, token });
    setBusy(false);
    if (err) {
      setError(authErrorMessage(err));
      return;
    }
    await navigate({ to: '/login', search: { notice: 'password-set', redirect: invite ? '/account' : undefined } });
  };

  return (
    <AuthLayout
      title={title}
      description={
        invite
          ? 'Choose a password for your account.'
          : 'Signing in with the new password signs you out everywhere else.'
      }
    >
      {error && (
        <Alert color="red" icon={<IconAlertCircle size={18} />} role="alert">
          {error}{' '}
          {!invite && (
            <AnchorLink to="/forgot-password" inherit underline="always">
              Ask for a new link
            </AnchorLink>
          )}
        </Alert>
      )}
      <form onSubmit={form.onSubmit((v) => void submit(v))}>
        <Stack gap="sm">
          <NewPasswordFields form={form} minLength={minLength} label={invite ? 'Password' : 'New password'} />
          <Button type="submit" loading={busy}>
            {invite ? 'Create my account' : 'Save the new password'}
          </Button>
        </Stack>
      </form>
      {invite && (me.data.config.providers.includes('google') || me.data.config.providers.includes('microsoft')) && (
        <>
          <Divider label="or" labelPosition="center" />
          <Text size="sm" c="dimmed">
            Use the account with the same email address the invitation was sent to.
          </Text>
          <SocialButtons config={me.data.config} callbackPath="/account" onError={setError} />
        </>
      )}
    </AuthLayout>
  );
}
