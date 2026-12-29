import '@mantine/core/styles/PasswordInput.layer.css';
import {
  Alert,
  Anchor,
  Button,
  Checkbox,
  Divider,
  Group,
  Loader,
  PasswordInput,
  Stack,
  Text,
  TextInput,
} from '@mantine/core';
import { schemaResolver, useForm } from '@mantine/form';
import { IconAlertCircle, IconInfoCircle } from '@tabler/icons-react';
import { getRouteApi, useNavigate } from '@tanstack/react-router';
import { useEffect, useState, type JSX } from 'react';
import { z } from 'zod';
import { authClient } from '../../auth/client';
import { authErrorMessage, oauthErrorMessage } from '../../auth/messages';
import { CONFIRMED_PATH, safeRedirect } from '../../auth/redirect';
import { useMe, useRefreshMe } from '../../auth/session';
import { isPausedWithoutData } from '../../api/queryState';
import { AnchorLink } from '../../components/AnchorLink';
import { SocialButtons } from '../../components/auth/SocialButtons';
import { OfflineUnavailableState } from '../../components/OfflineUnavailableState';
import { QueryErrorAlert } from '../../components/QueryErrorAlert';
import { AuthLayout } from './AuthLayout';

const route = getRouteApi('/login');

const NOTICES = {
  'password-set': 'Your password is saved. Sign in to continue.',
  verified: 'Your email is confirmed. Sign in to continue.',
  expired: 'For your security, admin sign-ins last 12 hours. Sign in again to continue.',
  'signed-out': 'You are signed out.',
} as const;

const passwordSchema = z.object({
  email: z.email('Enter your email address'),
  password: z.string().min(1, 'Enter your password'),
});

const codeSchema = z.object({
  code: z.string().trim().min(6, 'Enter the code').max(32),
  trustDevice: z.boolean(),
});

type Step = 'password' | 'totp' | 'backup';

export function LoginPage(): JSX.Element {
  const search = route.useSearch();
  const navigate = useNavigate();
  const me = useMe();
  const refreshMe = useRefreshMe();
  const [step, setStep] = useState<Step>('password');
  const [error, setError] = useState<string | null>(() => oauthErrorMessage(search.error));
  const [busy, setBusy] = useState(false);
  const target = safeRedirect(search.redirect);

  const finish = async (data?: unknown): Promise<void> => {
    await refreshMe();
    if (data && typeof data === 'object' && 'redirect' in data && 'url' in data) {
      const rec = data as { redirect?: unknown; url?: unknown };
      if (rec.redirect === true && typeof rec.url === 'string' && rec.url.length > 0) {
        if (/^https?:\/\//i.test(rec.url)) {
          window.location.assign(rec.url);
          return;
        }
        await navigate({ href: rec.url, replace: true });
        return;
      }
    }
    await navigate({ href: target, replace: true });
  };

  // Already signed in (e.g. back button): go where they were heading, unless the session expired.
  const signedIn = me.data?.user != null && search.notice !== 'expired';
  useEffect(() => {
    if (signedIn) void navigate({ href: target, replace: true });
  }, [signedIn, navigate, target]);

  const passwordForm = useForm({
    mode: 'uncontrolled',
    initialValues: { email: '', password: '' },
    validate: schemaResolver(passwordSchema, { sync: true }),
  });
  const codeForm = useForm({
    mode: 'uncontrolled',
    initialValues: { code: '', trustDevice: false },
    validate: schemaResolver(codeSchema, { sync: true }),
  });

  const run = async (action: () => Promise<void>): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } finally {
      setBusy(false);
    }
  };

  const signInWithPassword = (values: z.infer<typeof passwordSchema>): Promise<void> =>
    run(async () => {
      const { data, error: err } = await authClient.signIn.email({ ...values, rememberMe: true });
      if (err) {
        if (err.code === 'EMAIL_NOT_VERIFIED') {
          await authClient.sendVerificationEmail({ email: values.email, callbackURL: CONFIRMED_PATH });
        }
        setError(authErrorMessage(err));
        return;
      }
      if ('twoFactorRedirect' in data && data.twoFactorRedirect) {
        setStep('totp');
        return;
      }
      await finish(data);
    });

  const verifyCode = (values: z.infer<typeof codeSchema>): Promise<void> =>
    run(async () => {
      const code = values.code.replace(/\s+/g, '');
      const { data, error: err } =
        step === 'backup'
          ? await authClient.twoFactor.verifyBackupCode({ code, trustDevice: values.trustDevice })
          : await authClient.twoFactor.verifyTotp({ code, trustDevice: values.trustDevice });
      if (err) {
        setError(authErrorMessage(err));
        return;
      }
      await finish(data);
    });

  if (isPausedWithoutData(me)) {
    return (
      <AuthLayout title="Sign in">
        <OfflineUnavailableState
          onRetry={() => {
            void me.refetch();
          }}
        />
      </AuthLayout>
    );
  }
  if (me.isPending) {
    return (
      <AuthLayout title="Sign in">
        <Group justify="center">
          <Loader size="sm" />
        </Group>
      </AuthLayout>
    );
  }
  if (me.error) {
    return (
      <AuthLayout title="Sign in">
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
  const config = me.data.config;
  if (!config.enabled) {
    return (
      <AuthLayout title="Sign in">
        <Text>Signing in isn’t available on this site.</Text>
      </AuthLayout>
    );
  }

  const errorAlert = error && (
    <Alert color="red" icon={<IconAlertCircle size={18} />} role="alert">
      {error}
    </Alert>
  );

  if (step !== 'password') {
    const backup = step === 'backup';
    return (
      <AuthLayout
        title="Two-step verification"
        description={
          backup
            ? 'Enter one of the backup codes you saved when you set up your authenticator app.'
            : 'Enter the 6-digit code from your authenticator app.'
        }
      >
        {errorAlert}
        <form onSubmit={codeForm.onSubmit((v) => void verifyCode(v))}>
          <Stack gap="sm">
            <TextInput
              label={backup ? 'Backup code' : 'Code'}
              autoComplete="one-time-code"
              inputMode={backup ? 'text' : 'numeric'}
              autoFocus
              required
              key={codeForm.key('code')}
              {...codeForm.getInputProps('code')}
            />
            <Checkbox
              label="Trust this device for 30 days"
              key={codeForm.key('trustDevice')}
              {...codeForm.getInputProps('trustDevice', { type: 'checkbox' })}
            />
            <Button type="submit" loading={busy}>
              Verify
            </Button>
          </Stack>
        </form>
        <Anchor
          component="button"
          type="button"
          size="sm"
          onClick={() => {
            setError(null);
            codeForm.reset();
            setStep(backup ? 'totp' : 'backup');
          }}
        >
          {backup ? 'Use the authenticator app instead' : 'Can’t use your app? Use a backup code'}
        </Anchor>
      </AuthLayout>
    );
  }

  // A confirmation link that failed comes back with both.
  const notice = search.notice && search.error === undefined ? NOTICES[search.notice] : null;
  return (
    <AuthLayout title="Sign in">
      {notice && (
        <Alert color="blue" icon={<IconInfoCircle size={18} />}>
          {notice}
        </Alert>
      )}
      {errorAlert}

      {(config.providers.includes('google') || config.providers.includes('microsoft')) && (
        <>
          <SocialButtons config={config} callbackPath={target} onError={setError} />
          <Divider label="or with your email" labelPosition="center" />
        </>
      )}

      <form onSubmit={passwordForm.onSubmit((v) => void signInWithPassword(v))}>
        <Stack gap="sm">
          <TextInput
            label="Email"
            type="email"
            autoComplete="username"
            required
            key={passwordForm.key('email')}
            {...passwordForm.getInputProps('email')}
          />
          <PasswordInput
            label="Password"
            autoComplete="current-password"
            required
            key={passwordForm.key('password')}
            {...passwordForm.getInputProps('password')}
          />
          <Group justify="flex-end">
            <AnchorLink to="/forgot-password" size="sm">
              Forgot your password?
            </AnchorLink>
          </Group>
          <Button type="submit" loading={busy}>
            Sign in
          </Button>
        </Stack>
      </form>

      {config.signupMode !== 'invite' && (
        <Text size="sm" ta="center">
          New here?{' '}
          <AnchorLink to="/register" search={{ redirect: search.redirect }} underline="always">
            Create an account
          </AnchorLink>
        </Text>
      )}
    </AuthLayout>
  );
}
