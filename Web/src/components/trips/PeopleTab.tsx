import { ActionIcon, Badge, Button, Group, Menu, Modal, Stack, Text, Textarea, Checkbox, Loader } from '@mantine/core';
import { IconDots, IconUserPlus } from '@tabler/icons-react';
import { MAX_TRIP_NOTE, MAX_TRIP_PEOPLE } from '@ga-hunts/api/trips';
import { useNavigate } from '@tanstack/react-router';
import dayjs from 'dayjs';
import { useState, type JSX } from 'react';
import { api, unwrap } from '../../api/client';
import { useFriends } from '../../friends/useFriends';
import { todayIso } from '../../search/when';
import { isOut } from '../../trips/core/checkIn';
import {
  myPart,
  nextMaker,
  partBody,
  personDatesLabel,
  type MyPart,
  type TripDto,
  type TripPersonDto,
} from '../../trips/core/plan';
import { useTouch } from '../../trips/useTouch';
import { useTripChange } from '../../trips/useTrips';
import { AnchorLink } from '../AnchorLink';
import { Section } from '../Section';
import { UserAvatar } from '../UserAvatar';
import { FollowersSection } from './Followers';
import { OverdueInfo } from './OverdueInfo';
import { TripSheet } from './TripSheet';
import { YourPart } from './YourPart';

/** "Invited today", "Invited Dec 20". */
function invitedLabel(at: string | null, today: string): string {
  if (at === null) return 'Invited';
  const day = dayjs(at);
  return day.format('YYYY-MM-DD') === today ? 'Invited today' : `Invited ${day.format('MMM D')}`;
}

/** Under a person's name: who made the trip, their own dates, and whether they can edit it. */
function aboutPerson(trip: TripDto, person: TripPersonDto, today: string): string {
  if (person.status === 'invited') return invitedLabel(person.invited_at, today);
  return [
    ...(person.role === 'maker' ? ['Made this trip'] : []),
    personDatesLabel(trip, person),
    ...(person.role === 'editor' ? ['can edit the trip'] : []),
  ].join(' · ');
}

/**
 * The People tab: who is on the trip, with each one's own dates, and who hasn't answered. Your row has Your dates;
 * the trip's maker has a menu on the others' rows; editors invite friends. Below it, who follows you from home, and what
 * the others get if you are overdue.
 */
export function PeopleTab({
  trip,
  me,
  onlineIds,
  onYourDates,
  onInvite,
  onOverdueInfo,
  onFollow,
}: {
  readonly trip: TripDto;
  readonly me: string;
  readonly onlineIds?: ReadonlySet<string>;
  readonly onYourDates: () => void;
  readonly onInvite: () => void;
  readonly onOverdueInfo: () => void;
  /** "Let someone follow you". */
  readonly onFollow: () => void;
}): JSX.Element {
  const { touch } = useTouch();
  const today = todayIso();
  const maker = trip.me.role === 'maker';
  const canEdit = maker || trip.me.role === 'editor';
  const full = trip.people.length >= MAX_TRIP_PEOPLE;
  const members = (
    <Section
      title="On this trip"
      description="Everyone here sees the whole plan, and adds their own dates, place to stay and pins."
    >
      <Stack gap="xs" component="ul" m={0} p={0} style={{ listStyle: 'none' }}>
        {trip.people.map((person) => {
          const self = person.user.id === me;
          return (
            <Group
              key={person.user.id}
              component="li"
              justify="space-between"
              gap="xs"
              mih={48}
              aria-label={person.user.name}
            >
              {/* On the narrowest phones "No answer yet" goes under the name instead of squeezing it. */}
              <Group gap="sm" wrap="nowrap" style={{ minWidth: 0, flex: '1 1 8rem' }}>
                <UserAvatar name={person.user.name} image={person.user.image} size={36} aria-hidden />
                <Stack gap={0} style={{ minWidth: 0 }}>
                  <Group gap={6} wrap="wrap" align="center">
                    <Text size="sm" fw={600} style={{ overflowWrap: 'anywhere' }}>
                      {person.user.name}
                      {self ? ' (you)' : ''}
                    </Text>
                    {person.status === 'going' && (onlineIds?.has(person.user.id) ?? false) && (
                      <Group gap={4} wrap="nowrap">
                        <span
                          aria-hidden
                          style={{
                            width: 8,
                            height: 8,
                            borderRadius: 999,
                            background: 'var(--mantine-color-green-6)',
                            flexShrink: 0,
                          }}
                        />
                        <Text size="xs" c="dimmed">
                          Online
                        </Text>
                      </Group>
                    )}
                  </Group>
                  <Text size="xs" c="dimmed">
                    {aboutPerson(trip, person, today)}
                  </Text>
                </Stack>
              </Group>
              <Group gap="xs" wrap="nowrap" ml="auto" style={{ flexShrink: 0 }}>
                {person.status === 'invited' && (
                  <Badge color="gray" variant="light" style={{ color: 'inherit' }}>
                    No answer yet
                  </Badge>
                )}
                {self && (
                  <Button variant="default" size="xs" style={touch} onClick={onYourDates}>
                    Your dates
                  </Button>
                )}
                {maker && !self && <PersonMenu trip={trip} person={person} />}
              </Group>
            </Group>
          );
        })}
      </Stack>
      {canEdit && (
        <Group>
          <Button
            variant="default"
            leftSection={<IconUserPlus size={18} aria-hidden />}
            style={touch}
            disabled={full}
            onClick={onInvite}
          >
            Invite friends
          </Button>
          {full && (
            <Text size="sm" c="dimmed">
              A trip can have at most {MAX_TRIP_PEOPLE} people.
            </Text>
          )}
        </Group>
      )}
    </Section>
  );
  return (
    <Stack gap="md">
      {members}
      {(trip.ended_at === null || trip.followers.length > 0) && <FollowersSection trip={trip} onAdd={onFollow} />}
      <OverdueInfo trip={trip} onChange={onOverdueInfo} />
    </Stack>
  );
}

/** What the maker can do about someone: let them edit the trip, take back an invite, or remove them (asked first). */
function PersonMenu({ trip, person }: { readonly trip: TripDto; readonly person: TripPersonDto }): JSX.Element {
  const change = useTripChange(trip.id);
  const [removing, setRemoving] = useState(false);
  const [busy, setBusy] = useState(false);
  const name = person.user.name;
  const param = { tripId: String(trip.id), userId: person.user.id };
  const out = isOut(trip, person.user.id);
  const remove = async (): Promise<void> => {
    setBusy(true);
    const done = await change(() => unwrap(api.trips[':tripId'].people[':userId'].$delete({ param })));
    setBusy(false);
    if (done !== undefined) setRemoving(false);
  };
  return (
    <>
      <Menu position="bottom-end" withinPortal>
        <Menu.Target>
          <ActionIcon variant="subtle" color="gray" size={44} aria-label={`More for ${name}`}>
            <IconDots size={18} />
          </ActionIcon>
        </Menu.Target>
        <Menu.Dropdown>
          {person.status === 'invited' ? (
            <Menu.Item color="red" onClick={() => void remove()}>
              Take back the invite
            </Menu.Item>
          ) : (
            <>
              <Menu.Item
                onClick={() =>
                  void change(() =>
                    unwrap(
                      api.trips[':tripId'].people[':userId'].$patch({
                        param,
                        json: { can_edit: person.role !== 'editor' },
                      }),
                    ),
                  )
                }
              >
                {person.role === 'editor' ? 'Stop letting them edit the trip' : 'Let them edit the trip'}
              </Menu.Item>
              <Menu.Item
                color="red"
                onClick={() => {
                  setRemoving(true);
                }}
              >
                Remove from this trip
              </Menu.Item>
            </>
          )}
        </Menu.Dropdown>
      </Menu>
      <Modal
        opened={removing}
        onClose={() => {
          setRemoving(false);
        }}
        title={`Remove ${name} from this trip?`}
        centered
        closeButtonProps={{ 'aria-label': 'Close' }}
      >
        <Stack gap="sm">
          <Text size="sm">
            {out
              ? `${name} isn’t home yet. Once they are home safe, you can remove them.`
              : 'Their own pins go, and they no longer see the trip. What they added for everyone stays, and their hunts stay Going on their own calendar.'}
          </Text>
          <Group justify="flex-end" gap="xs">
            <Button
              variant="default"
              onClick={() => {
                setRemoving(false);
              }}
            >
              {out ? 'OK' : 'Cancel'}
            </Button>
            {!out && (
              <Button color="red" loading={busy} onClick={() => void remove()}>
                Remove
              </Button>
            )}
          </Group>
        </Stack>
      </Modal>
    </>
  );
}

/** Your dates and where you stay. Choosing a place of your own opens the map next, to pin it (`onOwnPlace`). */
export function YourDatesSheet({
  trip,
  onClose,
  onOwnPlace,
}: {
  readonly trip: TripDto;
  readonly onClose: () => void;
  readonly onOwnPlace: () => void;
}): JSX.Element {
  const [part, setPart] = useState<MyPart>(() => myPart(trip));
  const [saving, setSaving] = useState(false);
  const change = useTripChange(trip.id);
  const { touch } = useTouch();
  const save = async (): Promise<void> => {
    setSaving(true);
    const body = partBody(trip, part);
    const done = await change(() =>
      unwrap(api.trips[':tripId'].me.$put({ param: { tripId: String(trip.id) }, json: { status: 'going', ...body } })),
    );
    setSaving(false);
    if (done === undefined) return;
    onClose();
    if (body.stay === 'own' && trip.me.stay !== 'own') onOwnPlace();
  };
  return (
    <TripSheet
      title="Your dates"
      onClose={onClose}
      footer={
        <>
          <Button variant="default" style={touch} onClick={onClose}>
            Cancel
          </Button>
          <Button style={touch} loading={saving} onClick={() => void save()}>
            Save
          </Button>
        </>
      }
    >
      <Stack gap="md">
        <YourPart trip={trip} value={part} onChange={setPart} datesLabel="When are you there?" />
        <Text size="sm" c="dimmed">
          Only yours changes. The trip’s own dates stay as they are.
        </Text>
      </Stack>
    </TripSheet>
  );
}

/** Invite friends who aren't on the trip yet, with a note for them. */
export function InviteFriendsSheet({
  trip,
  onClose,
}: {
  readonly trip: TripDto;
  readonly onClose: () => void;
}): JSX.Element {
  const friends = useFriends();
  const [picked, setPicked] = useState<readonly string[]>([]);
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const change = useTripChange(trip.id);
  const { touch } = useTouch();
  const here = new Set(trip.people.map((p) => p.user.id));
  const all = friends.data?.friends ?? [];
  const list = all.map((f) => f.user).filter((u) => !here.has(u.id));
  const room = MAX_TRIP_PEOPLE - trip.people.length;
  const send = async (): Promise<void> => {
    setSending(true);
    const done = await change(() =>
      unwrap(
        api.trips[':tripId'].invites.$post({
          param: { tripId: String(trip.id) },
          json: { user_ids: [...picked], ...(note.trim() ? { note: note.trim() } : {}) },
        }),
      ),
    );
    setSending(false);
    if (done !== undefined) onClose();
  };
  return (
    <TripSheet
      title="Invite friends"
      onClose={onClose}
      footer={
        <>
          <Button variant="default" style={touch} onClick={onClose}>
            Cancel
          </Button>
          <Button style={touch} loading={sending} disabled={picked.length === 0} onClick={() => void send()}>
            {picked.length > 1 ? `Send ${String(picked.length)} invites` : 'Send invite'}
          </Button>
        </>
      }
    >
      <Stack gap="md">
        <Text size="sm" c="dimmed">
          For friends who are going. They see the whole plan and add their own hunts and pins.
        </Text>
        {friends.isPending ? (
          <Loader role="status" aria-label="Loading your friends" />
        ) : list.length === 0 ? (
          <Text size="sm">
            {all.length > 0 ? 'All your friends are on this trip or invited. ' : 'No friends to invite yet. '}
            <AnchorLink to="/friends">Find people on the Friends page</AnchorLink>.
          </Text>
        ) : (
          <>
            <FriendTicks friends={list} picked={picked} onPick={setPicked} max={room} label="Friends" />
            <Textarea
              label="Note (optional)"
              placeholder="Meet at the check station at 5"
              maxLength={MAX_TRIP_NOTE}
              autosize
              minRows={1}
              value={note}
              onChange={(e) => {
                setNote(e.currentTarget.value);
              }}
            />
          </>
        )}
      </Stack>
    </TripSheet>
  );
}

/** Friends to tick, each with a word on what they are doing (`about`: "going on both hunts"). */
export function FriendTicks({
  friends,
  picked,
  onPick,
  max,
  label,
  about,
}: {
  readonly friends: readonly { readonly id: string; readonly name: string; readonly image: string | null }[];
  readonly picked: readonly string[];
  readonly onPick: (ids: readonly string[]) => void;
  readonly max: number;
  readonly label: string;
  readonly about?: (id: string) => string | null;
}): JSX.Element {
  return (
    <Checkbox.Group
      aria-label={label}
      value={[...picked]}
      onChange={(next) => {
        onPick(next.slice(0, max));
      }}
    >
      <Stack gap="xs">
        {friends.map((friend) => {
          const doing = about?.(friend.id) ?? null;
          return (
            <Checkbox
              key={friend.id}
              value={friend.id}
              disabled={picked.length >= max && !picked.includes(friend.id)}
              label={
                <Group gap="xs" wrap="nowrap">
                  {/* The initials would otherwise become part of the checkbox's name ("LW Lee Woods"). */}
                  <span aria-hidden style={{ display: 'contents' }}>
                    <UserAvatar name={friend.name} image={friend.image} size={24} />
                  </span>
                  <Text size="sm">{friend.name}</Text>
                  {doing && (
                    <Text size="xs" c="dimmed">
                      {doing}
                    </Text>
                  )}
                </Group>
              }
            />
          );
        })}
      </Stack>
    </Checkbox.Group>
  );
}

/**
 * Leave the trip, after saying what goes, what stays, and who has the trip next when its maker leaves. Someone who has
 * checked in says they are home safe first, so nobody is left looking for them.
 */
export function LeaveTripModal({
  trip,
  onClose,
  onHome,
}: {
  readonly trip: TripDto;
  readonly onClose: () => void;
  /** Someone who is out checks in as home safe first. */
  readonly onHome: () => void;
}): JSX.Element {
  const navigate = useNavigate();
  const change = useTripChange(trip.id);
  const [leaving, setLeaving] = useState(false);
  const next = trip.me.role === 'maker' ? nextMaker(trip) : null;
  const leave = async (): Promise<void> => {
    setLeaving(true);
    const done = await change(() =>
      unwrap(api.trips[':tripId'].me.$put({ param: { tripId: String(trip.id) }, json: { status: 'left' } })),
    );
    setLeaving(false);
    if (done === undefined) return;
    onClose();
    await navigate({ to: '/trips' });
  };
  if (isOut(trip, trip.me.user.id) || trip.question !== null) {
    return (
      <Modal opened onClose={onClose} title="Leave this trip?" centered closeButtonProps={{ 'aria-label': 'Close' }}>
        <Stack gap="sm">
          <Text size="sm">Check in as home safe first, so the others don’t look for you. Then you can leave.</Text>
          <Group justify="flex-end" gap="xs">
            <Button variant="default" onClick={onClose}>
              Cancel
            </Button>
            <Button onClick={onHome}>I’m home safe</Button>
          </Group>
        </Stack>
      </Modal>
    );
  }
  return (
    <Modal opened onClose={onClose} title="Leave this trip?" centered closeButtonProps={{ 'aria-label': 'Close' }}>
      <Stack gap="sm">
        <Text size="sm">
          Your own pins on it go. Your hunts stay Going on your calendar.
          {next ? ` ${next.user.name} has the trip after you.` : ''}
        </Text>
        <Group justify="flex-end" gap="xs">
          <Button variant="default" onClick={onClose}>
            Cancel
          </Button>
          <Button color="red" loading={leaving} onClick={() => void leave()}>
            Leave trip
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
