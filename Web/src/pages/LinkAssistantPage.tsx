import '@mantine/core/styles/Radio.layer.css';
import '@mantine/core/styles/RadioCard.layer.css';
import '@mantine/core/styles/RadioIndicator.layer.css';
import { Alert, Button, Container, List, Paper, Radio, Stack, Text, Title } from '@mantine/core';
import { IconAlertTriangle, IconRobot } from '@tabler/icons-react';
import { useRouter } from '@tanstack/react-router';
import { useMemo, useState, type JSX } from 'react';
import { pageFetch } from '../api/client';
import { useMe } from '../auth/session';
import { AnchorLink } from '../components/AnchorLink';
import { PageShell } from '../components/layout/PageShell';
import { useDocumentTitle } from '../hooks/useDocumentTitle';

type LinkChoice = 'review-on-site' | 'approve-in-chat';

function parseAssistantHost(clientId: string): { host: string; isLocalhost: boolean } {
  try {
    const parsed = new URL(clientId);
    const rawHost = parsed.hostname.toLowerCase();
    const unbracketed = rawHost.startsWith('[') && rawHost.endsWith(']') ? rawHost.slice(1, -1) : rawHost;
    const isLocalhost =
      unbracketed === 'localhost' ||
      unbracketed.endsWith('.localhost') ||
      unbracketed === '::1' ||
      unbracketed.startsWith('127.');
    return { host: rawHost, isLocalhost };
  } catch {
    const lower = clientId.trim().toLowerCase();
    return { host: clientId || 'Unknown assistant', isLocalhost: lower === 'localhost' || lower === '127.0.0.1' };
  }
}

function buildSignedOAuthQuery(search: string): string | null {
  const params = new URLSearchParams(search);
  if (!params.has('sig')) return null;
  const names = params.getAll('ba_param');
  if (names.length === 0) return null;
  const allowed = new Set(names);
  const out = new URLSearchParams();
  for (const [k, v] of params.entries()) {
    if (k === 'sig' || k === 'ba_param' || allowed.has(k)) out.append(k, v);
  }
  return out.toString();
}

interface LinkRequest {
  readonly clientId: string;
  readonly oauthQuery: string;
  /** When its signature stops counting (ms since 1970); null when it doesn't say. */
  readonly expiresAt: number | null;
}

/** What the assistant asked for; null when the address lacks a part that the server would refuse it without. */
function linkRequest(search: string): LinkRequest | null {
  const oauthQuery = buildSignedOAuthQuery(search);
  if (oauthQuery === null) return null;
  // The signature says which names it covers, not how often each may stand there: with a second client put in front,
  // the page would name that one. So each at most once.
  const signed = new URLSearchParams(oauthQuery);
  const [clientId, ...otherClients] = signed.getAll('client_id');
  const [until, ...otherTimes] = signed.getAll('exp');
  if (!clientId || otherClients.length > 0 || otherTimes.length > 0) return null;
  const exp = Number(until ?? '');
  return { clientId, oauthQuery, expiresAt: exp > 0 ? exp * 1000 : null };
}

const isExpired = ({ expiresAt }: LinkRequest): boolean => expiresAt !== null && expiresAt <= Date.now();

/**
 * OAuth 2.1 consent page (`/link-assistant`, Mockup 4): the form, or where to start again when the address holds no
 * request that the server would still take.
 */
export function LinkAssistantPage(): JSX.Element {
  useDocumentTitle('Link an AI assistant');
  // The address as it arrived. The router's own `searchStr` writes the repeated `ba_param` as one list, which would no
  // longer match the signature.
  const { search } = useRouter().history.location;
  const request = useMemo(() => linkRequest(search), [search]);
  const [arrivedLate] = useState(() => request !== null && isExpired(request));
  return (
    <PageShell>
      <Container size="sm" px={0}>
        <Stack gap="lg" py="md">
          {request === null || arrivedLate ? (
            <>
              <Title order={1} size="h2">
                Link an AI assistant
              </Title>
              <Alert color="orange" icon={<IconAlertTriangle size={18} />}>
                {request === null
                  ? 'This link is incomplete, so there is nothing to approve here.'
                  : 'This request to link has expired.'}{' '}
                Start the connection again from your AI assistant.
              </Alert>
              <AnchorLink to="/ai-assistant" w="fit-content">
                How to connect an assistant
              </AnchorLink>
            </>
          ) : (
            <LinkForm request={request} />
          )}
        </Stack>
      </Container>
    </PageShell>
  );
}

/**
 * Identifies the assistant by the host of its `client_id` URL (never its self-claimed name), warns for localhost
 * clients, and pre-selects neither choice.
 */
function LinkForm({ request }: { readonly request: LinkRequest }): JSX.Element {
  const { host, isLocalhost } = parseAssistantHost(request.clientId);
  const user = useMe().data?.user;
  const [choice, setChoice] = useState<LinkChoice | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (): Promise<void> => {
    if (!choice) {
      setError('Choose how you want to review plans before continuing.');
      return;
    }
    if (isExpired(request)) {
      setError('This request to link has expired. Start the connection again from your AI assistant.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const accept = choice === 'approve-in-chat';
      const res = await pageFetch('/api/auth/oauth2/consent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          accept,
          oauth_query: request.oauthQuery,
        }),
      });
      if (!res.ok) {
        // OAuth's own refusals, Better Auth's, and the site's (someone else is signed in here by now).
        const body = (await res.json().catch(() => null)) as {
          error_description?: string;
          message?: string;
          error?: string | { message?: string };
        } | null;
        const own = typeof body?.error === 'object' ? body.error.message : undefined;
        setError(own ?? body?.error_description ?? body?.message ?? 'Could not complete linking. Try again.');
        return;
      }
      const data = (await res.json()) as { redirect?: boolean; url?: string };
      if (data.redirect && typeof data.url === 'string' && data.url.length > 0) {
        window.location.assign(data.url);
      } else {
        setError('Linking completed without a return address. You can close this tab.');
      }
    } catch {
      setError('Could not reach the server. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Stack gap={4}>
        <Title order={1} size="h2">
          Link an AI assistant
        </Title>
        <Text size="sm" c="dimmed">
          <strong>{host}</strong> is asking to connect to your account. Always check the host name above—it comes from
          the assistant’s verified address.
        </Text>
        {user && (
          <Text size="sm">
            This links it to{' '}
            {user.name ? (
              <>
                <strong>{user.name}</strong>’s account ({user.email})
              </>
            ) : (
              <>
                the account of <strong>{user.email}</strong>
              </>
            )}
            .
          </Text>
        )}
      </Stack>

      {isLocalhost && (
        <Alert color="orange" icon={<IconAlertTriangle size={18} />} title="App on your own computer">
          This request comes from a local address ({host}). Only link it if you started this assistant yourself.
        </Alert>
      )}

      <Radio.Group
        label="How do you want to review and save hunt plans?"
        value={choice ?? ''}
        onChange={(val) => {
          setChoice(val as LinkChoice);
          setError(null);
        }}
      >
        <Stack gap="sm" mt="xs">
          <Paper withBorder p="md" radius="md">
            <Radio
              value="review-on-site"
              label="I review each plan on this site"
              description="Ends linking and shares nothing from your account. The assistant will give you review links to open here instead."
            />
          </Paper>

          <Paper withBorder p="md" radius="md">
            <Stack gap="sm">
              <Radio
                value="approve-in-chat"
                label="I approve plans in the chat"
                description="Lets this assistant read your saved hunts and free dates, and show plan cards you can approve."
              />
              {choice === 'approve-in-chat' && (
                <Stack gap="xs" pl="xl">
                  <Text size="sm" fw={600}>
                    What {host} can do:
                  </Text>
                  <List size="sm" spacing={4}>
                    <List.Item>Read your Going and Interested hunts</List.Item>
                    <List.Item>Read your marked free dates (so plans fit your calendar)</List.Item>
                    <List.Item>Show a plan card with an Approve button to add or update hunts</List.Item>
                  </List>
                  <Text size="sm" fw={600} mt={4}>
                    What {host} cannot do:
                  </Text>
                  <List size="sm" spacing={4}>
                    <List.Item>Remove hunts or change your free dates</List.Item>
                    <List.Item>See your email, phone number, friends, Ignored hunts, or trips</List.Item>
                    <List.Item>Use your admin permissions or change account settings</List.Item>
                  </List>
                  <Text size="xs" c="dimmed">
                    You can unlink this assistant or undo its changes anytime on your Account page.
                  </Text>
                </Stack>
              )}
            </Stack>
          </Paper>
        </Stack>
      </Radio.Group>

      {error && (
        <Alert color="red" role="alert">
          {error}
        </Alert>
      )}

      <Button leftSection={<IconRobot size={16} />} loading={busy} onClick={() => void submit()}>
        Continue
      </Button>
    </>
  );
}
