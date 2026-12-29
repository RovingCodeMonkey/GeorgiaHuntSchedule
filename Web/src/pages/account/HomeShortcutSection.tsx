import '@mantine/core/styles/Code.layer.css';
import type { HomeShortcutResponse, NewHomeShortcutResponse } from '@ga-hunts/api/rpc';
import { tripMoment } from '@ga-hunts/api/trip-events';
import { Anchor, Button, Code, Group, List, Loader, Modal, SegmentedControl, Stack, Text } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconCheck, IconCopy } from '@tabler/icons-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState, type JSX } from 'react';
import { api, unwrap } from '../../api/client';
import { samePageUser } from '../../api/pageUser';
import { QueryErrorAlert } from '../../components/QueryErrorAlert';
import { ErrorText, Section } from './shared';

const HOME_SHORTCUT_KEY = ['account', 'home-shortcut'] as const;
/** While its set-up is on the page, look whether the phone got through. */
const LOOK_EVERY_MS = 4_000;

const day = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });

/**
 * "Home safe from your phone": the phone's own automation calls the site when it gets home. A website can't notice that by
 * itself, so the person sets it up on the phone, once. The key is on the page only right after it was made.
 */
export function HomeShortcutSection(): JSX.Element {
  const queryClient = useQueryClient();
  const [made, setMade] = useState<NewHomeShortcutResponse | null>(null);
  const [busy, setBusy] = useState<'make' | 'off' | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** "Make a new key?": the old one stops at once, so a stray tap must not do it. */
  const [asking, setAsking] = useState(false);
  const query = useQuery({
    queryKey: HOME_SHORTCUT_KEY,
    queryFn: () => unwrap(api.me['home-shortcut'].$get()),
    refetchInterval: ({ state }) => (made && !state.data?.shortcut?.last_used_at ? LOOK_EVERY_MS : false),
  });
  const shortcut = query.data?.shortcut ?? null;

  const run = async (what: 'make' | 'off', change: () => Promise<HomeShortcutResponse>): Promise<void> => {
    setBusy(what);
    setError(null);
    const stillTheirs = samePageUser();
    try {
      // An answer on its way must not put the old state back.
      await queryClient.cancelQueries({ queryKey: HOME_SHORTCUT_KEY });
      if (!stillTheirs()) return;
      const { shortcut: now } = await change();
      // Emptied with the page once someone else is signed in (`signedInRoute`), a new key too. The next user has their own.
      if (!stillTheirs()) return;
      queryClient.setQueryData<HomeShortcutResponse>(HOME_SHORTCUT_KEY, { shortcut: now });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'That didn’t work. Try again.');
    }
    setBusy(null);
  };
  const make = (): Promise<void> =>
    run('make', async () => {
      const answer = await unwrap(api.me['home-shortcut'].$post());
      setMade(answer);
      return answer;
    });
  const turnOff = (): Promise<void> =>
    run('off', async () => {
      const answer = await unwrap(api.me['home-shortcut'].$delete());
      setMade(null);
      notifications.show({ message: 'Turned off. You can delete the automation on your phone too.' });
      return answer;
    });

  return (
    <Section
      title="Home safe from your phone"
      description="Your phone can check you in as home safe when it gets home, in case you forget. It’s a backup: keep checking in yourself."
    >
      <ErrorText message={error} />
      {query.error ? (
        <QueryErrorAlert title="Could not load this" error={query.error} onRetry={() => void query.refetch()} />
      ) : query.isPending ? (
        <Loader size="sm" />
      ) : shortcut ? (
        <>
          {made && <SetUp made={made} />}
          <Text size="sm" role="status">
            {shortcut.last_used_at
              ? `Your phone last got through at ${tripMoment(shortcut.last_used_at, new Date())}.`
              : made
                ? 'Waiting for your phone…'
                : `Made on ${day.format(new Date(shortcut.created_at))}. Your phone hasn’t used it yet.`}
          </Text>
          <Group gap="xs">
            <Button
              variant="default"
              loading={busy === 'make'}
              disabled={busy === 'off'}
              onClick={() => {
                setAsking(true);
              }}
            >
              Make a new key
            </Button>
            <Button
              variant="default"
              loading={busy === 'off'}
              disabled={busy === 'make'}
              onClick={() => void turnOff()}
            >
              Turn off
            </Button>
          </Group>
          <Text size="sm">
            For a new phone, or if someone else saw the key, make a new one. The old one stops working at once.
          </Text>
          <Modal
            opened={asking}
            onClose={() => {
              setAsking(false);
            }}
            title="Make a new key?"
            centered
          >
            <Stack gap="md">
              <Text size="sm">
                The key your phone has now stops working at once. Until you put the new one in the phone’s automation,
                the phone can’t check you in as home safe.
              </Text>
              <Group justify="flex-end" gap="xs">
                <Button
                  variant="default"
                  onClick={() => {
                    setAsking(false);
                  }}
                >
                  Keep the old key
                </Button>
                <Button
                  onClick={() => {
                    setAsking(false);
                    void make();
                  }}
                >
                  Replace the key
                </Button>
              </Group>
            </Stack>
          </Modal>
        </>
      ) : (
        <>
          <Text size="sm">
            You set it up on the phone itself, so open this page there. It takes a few minutes, once. Only the moment
            your phone calls is sent, never where it is.
          </Text>
          <Group>
            <Button loading={busy === 'make'} onClick={() => void make()}>
              Set it up
            </Button>
          </Group>
        </>
      )}
      <Text size="sm">
        It only counts while you’re out on a trip. If the others were told that you’re overdue, it tells them you’re
        home safe. We tell you when it checked you in, and you can take that back for a day.
      </Text>
    </Section>
  );
}

type Phone = 'iphone' | 'android';
const PHONES: { value: Phone; label: string }[] = [
  { value: 'iphone', label: 'iPhone' },
  { value: 'android', label: 'Samsung or Android' },
];

/** What to put where on the phone. */
function SetUp({ made }: { readonly made: NewHomeShortcutResponse }): JSX.Element {
  const [phone, setPhone] = useState<Phone>(navigator.userAgent.includes('Android') ? 'android' : 'iphone');
  return (
    <Stack gap="sm">
      <CopyRow label="Address" text={`${window.location.origin}/api/trips/home-shortcut`} />
      <CopyRow label="Header name" text="Authorization" />
      <CopyRow label="Your key (the header’s value)" text={`Bearer ${made.token}`} />
      <Text size="sm" fw={600}>
        The key is shown only now. Don’t share it: whoever has it can check you in as home safe.
      </Text>
      <div role="group" aria-label="Your phone">
        <SegmentedControl fullWidth value={phone} onChange={setPhone} data={PHONES} />
      </div>
      {phone === 'iphone' ? (
        <List type="ordered" spacing={6} size="sm">
          <List.Item>
            In the <strong>Shortcuts</strong> app, open <strong>Automation</strong> and add a new one.
          </List.Item>
          <List.Item>
            Choose <strong>Arrive</strong> and your home, or <strong>Wi-Fi</strong> and your home’s network. Set it to{' '}
            <strong>Run Immediately</strong>.
          </List.Item>
          <List.Item>
            Add the action <strong>Get Contents of URL</strong> and paste the address.
          </List.Item>
          <List.Item>
            Under <strong>Show More</strong>, set Method to <strong>POST</strong>, and add a header with the name and
            the key above.
          </List.Item>
          <List.Item>If your phone asks, allow it to run while the phone is locked.</List.Item>
        </List>
      ) : (
        <List type="ordered" spacing={6} size="sm">
          <List.Item>
            Samsung’s routines can’t call a web address by themselves. Install the free app{' '}
            <Anchor
              href="https://http-shortcuts.rmy.ch/"
              target="_blank"
              rel="noopener noreferrer"
              underline="always"
              inherit
            >
              HTTP Shortcuts
            </Anchor>
            .
          </List.Item>
          <List.Item>
            In it, make a shortcut with the method <strong>POST</strong> and the address, and add a request header with
            the name and the key above.
          </List.Item>
          <List.Item>
            In <strong>Modes and Routines</strong>, add a routine: if you arrive at your home, or join its Wi-Fi, then
            open that shortcut.
          </List.Item>
          <List.Item>On another Android phone, any automation app that can run HTTP Shortcuts does the same.</List.Item>
        </List>
      )}
      <Text size="sm">
        Then run it once now, and wait for this page to say that your phone got through. If you’re checked in on a trip,
        that marks you home safe: take it back on the trip’s page.
      </Text>
    </Stack>
  );
}

function CopyRow({ label, text }: { readonly label: string; readonly text: string }): JSX.Element {
  const shown = useRef<HTMLElement>(null);
  const [copy, setCopy] = useState<'copied' | 'failed' | null>(null);
  const run = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(text);
      setCopy('copied');
    } catch {
      // Refused, or no clipboard (a page without HTTPS): select it, ready to copy by hand.
      if (shown.current) window.getSelection()?.selectAllChildren(shown.current);
      setCopy('failed');
    }
  };
  return (
    <Stack gap={2}>
      <Text size="sm" fw={600}>
        {label}
      </Text>
      <Group gap="xs" wrap="nowrap" align="flex-start">
        <Code ref={shown} block style={{ flex: 1, minWidth: 0, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
          {text}
        </Code>
        <Button
          variant="default"
          style={{ flexShrink: 0 }}
          aria-label={`Copy: ${label}`}
          leftSection={copy === 'copied' ? <IconCheck size={16} /> : <IconCopy size={16} />}
          onClick={() => void run()}
        >
          {copy === 'copied' ? 'Copied' : 'Copy'}
        </Button>
      </Group>
      {copy === 'failed' && (
        <Text size="sm" c="red" role="alert">
          It couldn’t be copied. It is selected above, so you can copy it yourself.
        </Text>
      )}
    </Stack>
  );
}
