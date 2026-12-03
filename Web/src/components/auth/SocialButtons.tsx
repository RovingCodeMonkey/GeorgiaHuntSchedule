import { Button, Stack } from '@mantine/core';
import { IconBrandGoogle, IconBrandWindows } from '@tabler/icons-react';
import { useState, type JSX } from 'react';
import type { AuthPublicConfig } from '@ga-hunts/api/rpc';
import { authClient } from '../../auth/client';
import { authErrorMessage } from '../../auth/messages';

type SocialProvider = 'google' | 'microsoft';

const PROVIDERS: readonly { id: SocialProvider; label: string; icon: JSX.Element }[] = [
  { id: 'google', label: 'Google', icon: <IconBrandGoogle size={18} /> },
  { id: 'microsoft', label: 'Microsoft', icon: <IconBrandWindows size={18} /> },
];

/**
 * "Continue with Google / Microsoft" for the providers the server has configured. The browser
 * leaves for the provider and comes back to `callbackPath` (or /login?error=… on failure).
 */
export function SocialButtons({
  config,
  callbackPath,
  onError,
}: {
  readonly config: AuthPublicConfig;
  readonly callbackPath: string;
  readonly onError: (message: string) => void;
}): JSX.Element | null {
  const [pending, setPending] = useState<SocialProvider | null>(null);
  const available = PROVIDERS.filter((p) => config.providers.includes(p.id));
  if (available.length === 0) return null;

  const start = async (provider: SocialProvider): Promise<void> => {
    setPending(provider);
    const { error } = await authClient.signIn.social({
      provider,
      callbackURL: callbackPath,
      errorCallbackURL: '/login',
    });
    if (error) {
      setPending(null);
      onError(authErrorMessage(error));
    }
  };

  return (
    <Stack gap="xs">
      {available.map((p) => (
        <Button
          key={p.id}
          variant="default"
          leftSection={p.icon}
          loading={pending === p.id}
          disabled={pending !== null && pending !== p.id}
          onClick={() => void start(p.id)}
        >
          Continue with {p.label}
        </Button>
      ))}
    </Stack>
  );
}
