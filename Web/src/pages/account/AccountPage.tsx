import '@mantine/core/styles/PasswordInput.layer.css';
import { Alert, Button, Container, Group, Loader, PasswordInput, Stack, Text, Title } from '@mantine/core';
import { IconShieldLock } from '@tabler/icons-react';
import { getRouteApi, useNavigate } from '@tanstack/react-router';
import { useRef, useState, type JSX } from 'react';
import { authClient } from '../../auth/client';
import { useMe, type MeResponse, type MeUser } from '../../auth/session';
import { ButtonLink } from '../../components/ButtonLink';
import { PageShell } from '../../components/layout/PageShell';
import { useDocumentTitle } from '../../hooks/useDocumentTitle';
import { QueryErrorAlert } from '../../components/QueryErrorAlert';
import { AuthenticatorSection } from './AuthenticatorSection';
import { ConfirmMfaSection } from './ConfirmMfaSection';
import { FriendSettingsSection } from './FriendSettingsSection';
import { HomeShortcutSection } from './HomeShortcutSection';
import { LinkedAssistantsSection } from './LinkedAssistantsSection';
import { useLinkedAccounts } from './account-data';
import { LinkedAccountsSection, SessionsSection } from './ConnectionsSection';
import { NearbyAsksSection } from './NearbyAsksSection';
import { NotificationsSection } from './NotificationsSection';
import { PasswordSection } from './PasswordSection';
import { ProfileSection } from './ProfileSection';
import { SearchSettingsSection } from './SearchSettingsSection';
import { runAction } from './account-data';
import { ErrorText, Section } from './shared';

const route = getRouteApi('/signed-in/account');

/** Account and security settings for any signed-in user. */
export function AccountPage(): JSX.Element {
  const me = useMe();
  const accounts = useLinkedAccounts();
  const user = me.data?.user;
  const config = me.data?.config;
  const loadError = me.error ?? accounts.error;
  useDocumentTitle('Account and security');

  if (loadError) {
    return (
      <PageShell>
        <Container size="sm" px={0}>
          <QueryErrorAlert
            title="Could not load your account"
            error={loadError}
            onRetry={() => {
              if (me.error) void me.refetch();
              if (accounts.error) void accounts.refetch();
            }}
          />
        </Container>
      </PageShell>
    );
  }
  if (!user || !config || accounts.isPending) {
    return (
      <PageShell>
        <Loader />
      </PageShell>
    );
  }
  const hasPassword = accounts.data?.some((a) => a.providerId === 'credential') ?? false;
  // The page's frame stays in this component, so that the header is the same one as while loading: a menu opened then
  // stays open.
  return (
    <PageShell>
      <AccountSections user={user} config={config} hasPassword={hasPassword} />
    </PageShell>
  );
}

function AccountSections({
  user,
  config,
  hasPassword,
}: {
  readonly user: MeUser;
  readonly config: MeResponse['config'];
  readonly hasPassword: boolean;
}): JSX.Element {
  const { mfa } = route.useSearch();
  const navigate = useNavigate();
  const needsMfa = user.staff && !user.mfaEnrolled;
  // Decided once for the visit: moving the authenticator step when set-up finishes would remount it and lose the backup
  // codes it is about to show.
  const [authenticatorFirst] = useState(needsMfa);

  return (
    <Container size="sm" px={0}>
      <Stack gap="lg" pb="xl">
        <Title order={1} size="h2">
          Account and security
        </Title>
        {needsMfa && (
          <Alert
            color={mfa === 'required' ? 'orange' : 'blue'}
            icon={<IconShieldLock size={18} />}
            title="One more step"
          >
            The admin area needs a second way to prove it’s you. Enter your password below, then set up an authenticator
            app.
          </Alert>
        )}
        {user.staff && user.mfaEnrolled && !user.mfaVerified && (
          <ConfirmMfaSection
            asked={mfa === 'verify'}
            onConfirmed={() => {
              if (mfa === 'verify') void navigate({ to: '/admin' });
            }}
          />
        )}
        {user.staff && user.mfaEnrolled && user.mfaVerified && (
          <Group>
            <ButtonLink to="/admin" leftSection={<IconShieldLock size={16} />}>
              Go to the admin area
            </ButtonLink>
          </Group>
        )}
        {/* Staff without an app set it up first, right under the banner; everyone else's order is unchanged. */}
        {authenticatorFirst && (
          <AuthenticatorSection user={user} hasPassword={hasPassword} focusPassword={mfa === 'required'} />
        )}
        <ProfileSection user={user} />
        <FriendSettingsSection />
        <NotificationsSection />
        <HomeShortcutSection />
        <NearbyAsksSection />
        <SearchSettingsSection user={user} />
        {!authenticatorFirst && <AuthenticatorSection user={user} hasPassword={hasPassword} />}
        <PasswordSection hasPassword={hasPassword} minLength={config.minPasswordLength} />
        <LinkedAccountsSection config={config} />
        <LinkedAssistantsSection />
        <SessionsSection />
        <DeleteAccountSection user={user} hasPassword={hasPassword} />
      </Stack>
    </Container>
  );
}

function DeleteAccountSection({
  user,
  hasPassword,
}: {
  readonly user: MeUser;
  readonly hasPassword: boolean;
}): JSX.Element {
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  const request = async (): Promise<void> => {
    if (hasPassword && password === '') {
      // Never a silent grey button: say what's missing.
      setPasswordError('Enter your password first');
      passwordRef.current?.focus();
      return;
    }
    setBusy(true);
    const message = await runAction(() =>
      authClient.deleteUser({ ...(hasPassword && { password }), callbackURL: '/login?notice=signed-out' }),
    );
    setError(message);
    setSent(message === null);
    setBusy(false);
  };

  return (
    <Section
      title="Delete account"
      danger
      description="Removes your account and signs you out everywhere. This can’t be undone."
    >
      <ErrorText message={error} />
      {sent ? (
        <Text size="sm">We’ve emailed {user.email} a link to confirm. Your account is deleted when you open it.</Text>
      ) : (
        <Group align="flex-end" gap="sm">
          {hasPassword && (
            <PasswordInput
              ref={passwordRef}
              label="Your password"
              autoComplete="current-password"
              value={password}
              error={passwordError}
              onChange={(e) => {
                setPassword(e.currentTarget.value);
                setPasswordError(null);
              }}
              style={{ flex: 1, minWidth: 200 }}
            />
          )}
          <Button color="red" variant="outline" loading={busy} onClick={() => void request()}>
            Delete my account
          </Button>
        </Group>
      )}
    </Section>
  );
}
