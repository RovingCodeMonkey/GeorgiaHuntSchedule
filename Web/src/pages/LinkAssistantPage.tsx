import '@mantine/core/styles/Radio.layer.css';
import '@mantine/core/styles/RadioCard.layer.css';
import '@mantine/core/styles/RadioIndicator.layer.css';
import { Alert, Button, Container, List, Paper, Radio, Stack, Text, Title } from '@mantine/core';
import { IconAlertTriangle, IconRobot } from '@tabler/icons-react';
import { useState, type JSX } from 'react';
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

/**
 * OAuth 2.1 consent page (`/link-assistant`, Mockup 4).
 * Identifies the assistant by the host of its `client_id` URL (never its self-claimed name),
 * warns for localhost clients, and pre-selects neither choice.
 */
export function LinkAssistantPage(): JSX.Element {
  useDocumentTitle('Link an AI assistant');
  const search = typeof window !== 'undefined' ? window.location.search : '';
  const params = new URLSearchParams(search);
  const clientId = params.get('client_id') ?? '';
  const oauthQuery = buildSignedOAuthQuery(search);
  const { host, isLocalhost } = parseAssistantHost(clientId);

  const [choice, setChoice] = useState<LinkChoice | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (): Promise<void> => {
    if (!choice) {
      setError('Choose how you want to review plans before continuing.');
      return;
    }
    if (!oauthQuery) {
      setError('This linking request is missing its signature or has expired. Start again from your assistant.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const accept = choice === 'approve-in-chat';
      const res = await fetch('/api/auth/oauth2/consent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          accept,
          oauth_query: oauthQuery,
        }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error_description?: string; message?: string } | null;
        setError(body?.error_description ?? body?.message ?? 'Could not complete linking. Try again.');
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
    <PageShell>
      <Container size="sm" px={0}>
        <Stack gap="lg" py="md">
          <Stack gap={4}>
            <Title order={1} size="h2">
              Link an AI assistant
            </Title>
            <Text size="sm" c="dimmed">
              <strong>{host}</strong> is asking to connect to your account. Always check the host name above—it comes
              from the assistant’s verified address.
            </Text>
          </Stack>

          {!clientId && (
            <Alert color="orange" icon={<IconAlertTriangle size={18} />}>
              No assistant was specified in this link. Start the connection from your AI assistant instead.
            </Alert>
          )}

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

          <Button
            leftSection={<IconRobot size={16} />}
            loading={busy}
            disabled={!clientId}
            onClick={() => void submit()}
          >
            Continue
          </Button>
        </Stack>
      </Container>
    </PageShell>
  );
}
