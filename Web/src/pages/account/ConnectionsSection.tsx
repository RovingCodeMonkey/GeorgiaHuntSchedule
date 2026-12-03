import { Badge, Button, Group, Loader, Stack, Text } from '@mantine/core';
import { IconBrandGoogle, IconBrandWindows, IconDeviceDesktop, IconKey } from '@tabler/icons-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type JSX } from 'react';
import type { AuthPublicConfig } from '@ga-hunts/api/rpc';
import { authClient } from '../../auth/client';
import {
  accountsQueryKey,
  authData,
  describeAgent,
  runAction,
  sessionsQueryKey,
  useLinkedAccounts,
} from './account-data';
import { ErrorText, Section } from './shared';

const PROVIDER_LABELS: Readonly<Record<string, { label: string; icon: JSX.Element }>> = {
  credential: { label: 'Email and password', icon: <IconKey size={18} /> },
  google: { label: 'Google', icon: <IconBrandGoogle size={18} /> },
  microsoft: { label: 'Microsoft', icon: <IconBrandWindows size={18} /> },
};

/** Google / Microsoft accounts linked to this one (sign in with any of them). */
export function LinkedAccountsSection({ config }: { readonly config: AuthPublicConfig }): JSX.Element {
  const queryClient = useQueryClient();
  const accounts = useLinkedAccounts();
  const [error, setError] = useState<string | null>(null);
  const social = (['google', 'microsoft'] as const).filter((p) => config.providers.includes(p));
  const linked = new Set(accounts.data?.map((a) => a.providerId));

  const unlink = async (accountId: string): Promise<void> => {
    setError(await runAction(() => authClient.unlinkAccount({ accountId }), 'Account unlinked'));
    await queryClient.invalidateQueries({ queryKey: accountsQueryKey });
  };
  const link = async (provider: 'google' | 'microsoft'): Promise<void> => {
    // Leaves for the provider and returns here.
    setError(await runAction(() => authClient.linkSocial({ provider, callbackURL: '/account' })));
  };

  return (
    <Section title="Ways to sign in">
      <ErrorText message={error} />
      {accounts.isPending && <Loader size="sm" />}
      <Stack gap="xs">
        {accounts.data?.map((a, _i, all) => {
          const info = PROVIDER_LABELS[a.providerId] ?? { label: a.providerId, icon: <IconKey size={18} /> };
          return (
            <Group key={a.id} justify="space-between" wrap="nowrap">
              <Group gap="xs">
                {info.icon}
                <Text size="sm">{info.label}</Text>
              </Group>
              {a.providerId !== 'credential' && all.length > 1 && (
                <Button size="xs" variant="subtle" color="red" onClick={() => void unlink(a.accountId)}>
                  Unlink
                </Button>
              )}
            </Group>
          );
        })}
      </Stack>
      {social.some((p) => !linked.has(p)) && (
        <Group gap="xs">
          {social
            .filter((p) => !linked.has(p))
            .map((p) => (
              <Button
                key={p}
                size="xs"
                variant="default"
                leftSection={PROVIDER_LABELS[p]?.icon}
                onClick={() => void link(p)}
              >
                Link {PROVIDER_LABELS[p]?.label}
              </Button>
            ))}
        </Group>
      )}
    </Section>
  );
}

const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

/** Devices signed in to this account; sign any of them out. */
export function SessionsSection(): JSX.Element {
  const queryClient = useQueryClient();
  const sessions = useQuery({ queryKey: sessionsQueryKey, queryFn: () => authData(authClient.listSessions()) });
  const current = useQuery({
    queryKey: [...sessionsQueryKey, 'current'],
    queryFn: () => authData(authClient.getSession()),
  });
  const [error, setError] = useState<string | null>(null);
  const currentId = current.data?.session.id;

  const refresh = (): Promise<void> => queryClient.invalidateQueries({ queryKey: sessionsQueryKey });
  const revoke = async (token: string): Promise<void> => {
    setError(await runAction(() => authClient.revokeSession({ token }), 'Signed out on that device'));
    await refresh();
  };
  const revokeOthers = async (): Promise<void> => {
    setError(await runAction(() => authClient.revokeOtherSessions(), 'Signed out everywhere else'));
    await refresh();
  };

  const others = sessions.data?.filter((s) => s.id !== currentId) ?? [];
  return (
    <Section title="Where you’re signed in">
      <ErrorText message={error} />
      {sessions.isPending && <Loader size="sm" />}
      <Stack gap="xs">
        {sessions.data?.map((s) => (
          <Group key={s.id} justify="space-between" wrap="nowrap">
            <Group gap="xs" wrap="nowrap" style={{ minWidth: 0 }}>
              <IconDeviceDesktop size={18} />
              <div style={{ minWidth: 0 }}>
                <Text size="sm" truncate>
                  {describeAgent(s.userAgent)} {s.id === currentId && <Badge size="xs">This device</Badge>}
                </Text>
                <Text size="xs" c="dimmed">
                  Signed in {dateTime.format(new Date(s.createdAt))}
                </Text>
              </div>
            </Group>
            {s.id !== currentId && (
              <Button size="xs" variant="subtle" color="red" onClick={() => void revoke(s.token)}>
                Sign out
              </Button>
            )}
          </Group>
        ))}
      </Stack>
      {others.length > 0 && (
        <div>
          <Button variant="default" size="xs" onClick={() => void revokeOthers()}>
            Sign out everywhere else
          </Button>
        </div>
      )}
    </Section>
  );
}
