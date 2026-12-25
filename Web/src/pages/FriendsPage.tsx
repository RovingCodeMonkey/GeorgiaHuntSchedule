import { MAX_USER_NAME, userNameProblem } from '@ga-hunts/api/user-names';
import {
  ActionIcon,
  Badge,
  Button,
  Container,
  Group,
  Loader,
  Menu,
  Modal,
  Stack,
  Text,
  TextInput,
  Title,
} from '@mantine/core';
import { IconDots, IconSearch, IconUserPlus, IconUsers } from '@tabler/icons-react';
import { useState, type JSX, type ReactNode, type SyntheticEvent } from 'react';
import { can, useMe } from '../auth/session';
import { EmptyState } from '../components/EmptyState';
import { HuntInvites } from '../components/friends/HuntInvites';
import { PageShell } from '../components/layout/PageShell';
import { QueryErrorAlert } from '../components/QueryErrorAlert';
import { UserAvatar } from '../components/UserAvatar';
import {
  friendErrorText,
  useFriendActions,
  useFriends,
  useFriendSearch,
  type FriendCandidateDto,
  type FriendLinkDto,
  type FriendSearchResponse,
} from '../friends/useFriends';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { Section } from '../components/Section';
import { sharedTrips } from '../trips/core/newTrip';
import { listNames } from '../trips/core/plan';
import { useTrips } from '../trips/useTrips';

/** Hunt invites, find people, answer requests and see friends (signed-in users). */
export function FriendsPage(): JSX.Element {
  useDocumentTitle('Friends');
  const friends = useFriends();
  const actions = useFriendActions();

  return (
    <PageShell>
      <Container size="sm" px={0}>
        <Stack gap="lg" pb="xl">
          <Title order={1} size="h2">
            Friends
          </Title>
          <HuntInvites />
          <FindPeople />
          {friends.isPending ? (
            <Loader />
          ) : friends.error ? (
            <QueryErrorAlert
              title="Could not load your friends"
              error={friends.error}
              onRetry={() => void friends.refetch()}
            />
          ) : (
            <>
              {(friends.data.incoming.length > 0 || friends.data.outgoing.length > 0) && (
                <Section title="Friend requests">
                  {friends.data.incoming.map((link) => (
                    <PersonRow key={link.user.id} person={link.user} note="Wants to be friends">
                      <Button size="xs" onClick={() => void actions.accept(link.user.id)}>
                        Accept
                      </Button>
                      <Button size="xs" variant="default" onClick={() => void actions.decline(link.user.id)}>
                        Decline
                      </Button>
                    </PersonRow>
                  ))}
                  {friends.data.outgoing.map((link) => (
                    <PersonRow key={link.user.id} person={link.user} note="Waiting for an answer">
                      <Button size="xs" variant="default" onClick={() => void actions.cancel(link.user.id)}>
                        Cancel request
                      </Button>
                    </PersonRow>
                  ))}
                </Section>
              )}
              <FriendList links={friends.data.friends} onRemove={(id) => void actions.remove(id)} />
            </>
          )}
        </Stack>
      </Container>
    </PageShell>
  );
}

function FriendList({
  links,
  onRemove,
}: {
  readonly links: readonly FriendLinkDto[];
  readonly onRemove: (userId: string) => void;
}): JSX.Element {
  const trips = useTrips().data;
  // Someone on a trip with this user stays on it: that is asked about first.
  const [asking, setAsking] = useState<{ readonly id: string; readonly name: string } | null>(null);
  // Its words stay while the dialog fades out.
  const [open, setOpen] = useState(false);
  const together = asking && trips ? sharedTrips(trips, asking.id) : [];
  return (
    <Section title="Your friends" description="Friends see which hunts you’re interested in or going on.">
      {links.length === 0 ? (
        <EmptyState icon={<IconUsers size={32} stroke={1.5} />} title="No friends yet">
          Find people above by their email, phone number or name.
        </EmptyState>
      ) : (
        links.map((link) => (
          <PersonRow key={link.user.id} person={link.user}>
            <Menu position="bottom-end" withinPortal>
              <Menu.Target>
                <ActionIcon variant="subtle" color="gray" aria-label={`More for ${link.user.name}`}>
                  <IconDots size={18} />
                </ActionIcon>
              </Menu.Target>
              <Menu.Dropdown>
                <Menu.Item
                  color="red"
                  onClick={() => {
                    if (trips && sharedTrips(trips, link.user.id).length > 0) {
                      setAsking(link.user);
                      setOpen(true);
                    } else onRemove(link.user.id);
                  }}
                >
                  Remove from friends
                </Menu.Item>
              </Menu.Dropdown>
            </Menu>
          </PersonRow>
        ))
      )}
      <Modal
        opened={open}
        onClose={() => {
          setOpen(false);
        }}
        title={`Remove ${asking?.name ?? ''} from your friends?`}
        centered
        closeButtonProps={{ 'aria-label': 'Close' }}
      >
        <Stack gap="sm">
          <Text size="sm">
            You’re both on {listNames(together.map((t) => t.name))}. This doesn’t take either of you off it: you still
            see each other there. To end that, leave the trip, or remove them on its People tab if you made it.
          </Text>
          <Group justify="flex-end" gap="xs">
            <Button
              variant="default"
              onClick={() => {
                setOpen(false);
              }}
            >
              Cancel
            </Button>
            <Button
              color="red"
              onClick={() => {
                if (asking) onRemove(asking.id);
                setOpen(false);
              }}
            >
              Remove from friends
            </Button>
          </Group>
        </Stack>
      </Modal>
    </Section>
  );
}

/** Search by email, phone or name; offers a site invitation when an email finds no one. */
function FindPeople(): JSX.Element {
  const me = useMe().data?.user;
  const search = useFriendSearch();
  const actions = useFriendActions();
  const [query, setQuery] = useState('');
  const [searched, setSearched] = useState('');

  const submit = (event: SyntheticEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const text = query.trim();
    if (!text) return;
    setSearched(text);
    search.mutate(text);
  };

  const ask = async (person: FriendCandidateDto): Promise<void> => {
    if (await (person.relation === 'incoming' ? actions.accept(person.id) : actions.request(person.id))) {
      search.mutate(searched);
    }
  };

  const ownEmail = searched.toLowerCase() === me?.email.toLowerCase();
  return (
    <Section
      title="Find people"
      description="Search by email address or phone number. Names find only people who allow it."
    >
      <form onSubmit={submit}>
        <Group align="flex-end" gap="sm" wrap="nowrap">
          <TextInput
            label="Email, phone or name"
            value={query}
            onChange={(e) => {
              setQuery(e.currentTarget.value);
            }}
            autoComplete="off"
            maxLength={200}
            style={{ flex: 1 }}
          />
          <Button type="submit" leftSection={<IconSearch size={16} />} loading={search.isPending}>
            Search
          </Button>
        </Group>
      </form>
      {search.error && (
        <Text size="sm" c="red" role="alert">
          {friendErrorText(search.error, 'The search failed. Try again.')}
        </Text>
      )}
      {!search.isPending && search.data && (
        <SearchResults
          result={search.data}
          ownEmail={ownEmail}
          searched={searched}
          canInvite={can(me, { friendInvite: ['send'] })}
          onAsk={(person) => void ask(person)}
          onInvite={(name) => actions.invite(searched, name)}
        />
      )}
    </Section>
  );
}

function SearchResults({
  result,
  searched,
  ownEmail,
  canInvite,
  onAsk,
  onInvite,
}: {
  readonly result: FriendSearchResponse;
  readonly searched: string;
  readonly ownEmail: boolean;
  readonly canInvite: boolean;
  readonly onAsk: (person: FriendCandidateDto) => void;
  readonly onInvite: (name: string) => Promise<boolean>;
}): JSX.Element {
  if (result.query_kind === null) {
    return (
      <Text size="sm" c="dimmed">
        Type a whole email address, a 10-digit phone number, or at least 3 letters of a name.
      </Text>
    );
  }
  if (ownEmail) {
    return (
      <Text size="sm" c="dimmed">
        That’s your own email address.
      </Text>
    );
  }
  if (result.results.length === 0) {
    if (result.query_kind === 'email' && canInvite) return <InviteForm email={searched} onInvite={onInvite} />;
    return (
      <Text size="sm" c="dimmed">
        {result.query_kind === 'name'
          ? 'No one found. Not everyone can be found by name: try their email or phone number.'
          : 'No one found.'}
      </Text>
    );
  }
  return (
    <Stack gap="xs" role="list" aria-label="People found">
      {result.results.map((person) => (
        <div role="listitem" key={person.id}>
          <PersonRow person={person}>
            <RelationAction person={person} onAsk={onAsk} />
          </PersonRow>
        </div>
      ))}
    </Stack>
  );
}

function RelationAction({
  person,
  onAsk,
}: {
  readonly person: FriendCandidateDto;
  readonly onAsk: (person: FriendCandidateDto) => void;
}): JSX.Element {
  switch (person.relation) {
    case 'friend':
      return <Badge variant="light">Friends</Badge>;
    case 'outgoing':
      return <Badge variant="default">Request sent</Badge>;
    case 'incoming':
      return (
        <Button
          size="xs"
          onClick={() => {
            onAsk(person);
          }}
        >
          Accept request
        </Button>
      );
    case 'none':
      return (
        <Button
          size="xs"
          leftSection={<IconUserPlus size={14} />}
          onClick={() => {
            onAsk(person);
          }}
        >
          Add friend
        </Button>
      );
  }
}

function InviteForm({
  email,
  onInvite,
}: {
  readonly email: string;
  readonly onInvite: (name: string) => Promise<boolean>;
}): JSX.Element {
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  if (sent) {
    return (
      <Text size="sm" c="green">
        Invitation sent. You’ll be friends once they join.
      </Text>
    );
  }
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const problem = name.trim() === '' ? null : userNameProblem(name);
        setError(problem);
        if (problem !== null) return;
        setBusy(true);
        void onInvite(name).then((ok) => {
          setBusy(false);
          setSent(ok);
        });
      }}
    >
      <Stack gap="xs">
        <Text size="sm">
          No one found with {email}. Invite them to join? We’ll email them a link, and you’ll be friends once they join.
        </Text>
        <Group align="flex-end" gap="sm" wrap="nowrap">
          <TextInput
            label="Their name (optional)"
            value={name}
            onChange={(e) => {
              setName(e.currentTarget.value);
            }}
            maxLength={MAX_USER_NAME}
            error={error}
            autoComplete="off"
            style={{ flex: 1 }}
          />
          <Button type="submit" variant="default" loading={busy}>
            Invite them to the site
          </Button>
        </Group>
      </Stack>
    </form>
  );
}

function PersonRow({
  person,
  note,
  children,
}: {
  readonly person: { readonly name: string; readonly image: string | null };
  readonly note?: string;
  readonly children?: ReactNode;
}): JSX.Element {
  return (
    <Group justify="space-between" wrap="nowrap" gap="sm">
      <Group gap="sm" wrap="nowrap" style={{ minWidth: 0 }}>
        <UserAvatar name={person.name} image={person.image} size={36} />
        <Stack gap={0} style={{ minWidth: 0 }}>
          <Text size="sm" fw={500} truncate>
            {person.name}
          </Text>
          {note && (
            <Text size="xs" c="dimmed">
              {note}
            </Text>
          )}
        </Stack>
      </Group>
      <Group gap="xs" wrap="nowrap">
        {children}
      </Group>
    </Group>
  );
}
