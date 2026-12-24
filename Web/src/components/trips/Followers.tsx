import '@mantine/core/styles/Radio.layer.css';
import '@mantine/core/styles/RadioCard.layer.css';
import '@mantine/core/styles/RadioIndicator.layer.css';
import type { FollowerBody, TripFollowerDto } from '@ga-hunts/api/rpc';
import { FOLLOWER_EMAILS_A_DAY, MAX_FOLLOWER_NAME, MAX_FOLLOWERS } from '@ga-hunts/api/trip-events';
import {
  ActionIcon,
  Button,
  Group,
  Loader,
  Menu,
  Modal,
  Radio,
  SegmentedControl,
  Stack,
  Text,
  TextInput,
} from '@mantine/core';
import { useClipboard } from '@mantine/hooks';
import { notifications } from '@mantine/notifications';
import { IconCheck, IconCopy, IconDots, IconLink, IconSend, IconUserHeart } from '@tabler/icons-react';
import { useState, type JSX } from 'react';
import { api, unwrap } from '../../api/client';
import { useFriends } from '../../friends/useFriends';
import { followerAbout, followerName } from '../../trips/core/follow';
import type { TripDto } from '../../trips/core/plan';
import { useNow } from '../../trips/useNow';
import { useTouch } from '../../trips/useTouch';
import { useTripChange } from '../../trips/useTrips';
import { AnchorLink } from '../AnchorLink';
import { Section } from '../Section';
import { UserAvatar } from '../UserAvatar';
import { ChoiceCard } from './ChoiceCard';
import { TripSheet } from './TripSheet';

/** The address of a follower's page. The key is after the #, so it reaches no server log. */
const followUrl = (key: string): string => `${window.location.origin}/t#${key}`;

/** Good enough to catch a slip; the server checks it again. */
const looksLikeEmail = (value: string): boolean => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

/**
 * "Following you from home" on the People tab: whom this user let follow them, whether they opened the page, and a way to
 * copy a link again or turn it off. Only this user sees it.
 */
export function FollowersSection({ trip, onAdd }: { readonly trip: TripDto; readonly onAdd: () => void }): JSX.Element {
  const { touch } = useTouch();
  const now = useNow();
  const { followers } = trip;
  const full = followers.length >= MAX_FOLLOWERS;
  return (
    <Section
      title="Following you from home"
      description="They see your own pins, days and check-ins, and nobody else’s. Only you see this list."
    >
      {followers.length > 0 && (
        <Stack gap="xs" component="ul" m={0} p={0} style={{ listStyle: 'none' }}>
          {followers.map((f) => (
            <Group key={f.id} component="li" justify="space-between" wrap="nowrap" mih={48} aria-label={f.name}>
              <Group gap="sm" wrap="nowrap" style={{ minWidth: 0 }}>
                <UserAvatar name={f.name} image={f.friend?.image ?? null} size={36} aria-hidden />
                <Stack gap={0} style={{ minWidth: 0 }}>
                  <Text size="sm" fw={600} style={{ overflowWrap: 'anywhere' }}>
                    {f.name}
                  </Text>
                  <Text size="xs" c="dimmed" style={{ overflowWrap: 'anywhere' }}>
                    {followerAbout(f, now)}
                  </Text>
                </Stack>
              </Group>
              <FollowerMenu trip={trip} follower={f} />
            </Group>
          ))}
        </Stack>
      )}
      <Group>
        <Button
          variant="default"
          leftSection={<IconUserHeart size={18} aria-hidden />}
          style={touch}
          disabled={full}
          onClick={onAdd}
        >
          Let someone follow you
        </Button>
        {full && (
          <Text size="sm" c="dimmed">
            At most {MAX_FOLLOWERS} people can follow you.
          </Text>
        )}
      </Group>
    </Section>
  );
}

function FollowerMenu({ trip, follower }: { readonly trip: TripDto; readonly follower: TripFollowerDto }): JSX.Element {
  const change = useTripChange(trip.id);
  const clipboard = useClipboard();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const name = followerName(follower);
  const { key } = follower;
  const turnOff = async (): Promise<void> => {
    setBusy(true);
    const param = { tripId: String(trip.id), followerId: String(follower.id) };
    const done = await change(() => unwrap(api.trips[':tripId'].followers[':followerId'].$delete({ param })));
    setBusy(false);
    if (done !== undefined) setAsking(false);
  };
  return (
    <>
      <Menu position="bottom-end" withinPortal>
        <Menu.Target>
          <ActionIcon variant="subtle" color="gray" size={44} aria-label={`More for ${follower.name}`}>
            <IconDots size={18} />
          </ActionIcon>
        </Menu.Target>
        <Menu.Dropdown>
          {key !== null && (
            <>
              <Menu.Item
                onClick={() => {
                  clipboard.copy(followUrl(key));
                  notifications.show({ message: `Link for ${name} copied. Anyone who has it can open it.` });
                }}
              >
                Copy the link
              </Menu.Item>
              <Menu.Item component="a" href={followUrl(key)} target="_blank" rel="noopener noreferrer">
                See what {name} sees
              </Menu.Item>
            </>
          )}
          <Menu.Item
            color="red"
            onClick={() => {
              setAsking(true);
            }}
          >
            {key === null ? 'Stop sharing' : 'Turn off the link'}
          </Menu.Item>
        </Menu.Dropdown>
      </Menu>
      <Modal
        opened={asking}
        onClose={() => {
          setAsking(false);
        }}
        title={`Stop sharing with ${name}?`}
        centered
        closeButtonProps={{ 'aria-label': 'Close' }}
      >
        <Stack gap="sm">
          <Text size="sm">
            {key === null
              ? `${name} no longer sees your part of this trip, and hears nothing if you’re overdue.`
              : `${name}’s link stops working at once, and ${name} hears nothing if you’re overdue.`}
          </Text>
          <Group justify="flex-end" gap="xs">
            <Button
              variant="default"
              onClick={() => {
                setAsking(false);
              }}
            >
              Cancel
            </Button>
            <Button color="red" loading={busy} onClick={() => void turnOff()}>
              {key === null ? 'Stop sharing' : 'Turn off'}
            </Button>
          </Group>
        </Stack>
      </Modal>
    </>
  );
}

/** Share: a private link for someone without an account, or a friend on the site; then the link, to send. */
export function FollowersSheet({
  trip,
  onClose,
}: {
  readonly trip: TripDto;
  readonly onClose: () => void;
}): JSX.Element {
  const [added, setAdded] = useState<number | null>(null);
  const follower = trip.followers.find((f) => f.id === added);
  return follower?.key ? (
    <LinkSheet name={follower.name} email={follower.email} linkKey={follower.key} onClose={onClose} />
  ) : (
    <ShareSheet
      trip={trip}
      onClose={onClose}
      onAdded={(id, friend) => {
        if (friend === null) {
          setAdded(id);
          return;
        }
        notifications.show({ color: 'green', message: `${friend} can follow you now, under Trips on this site.` });
        onClose();
      }}
    />
  );
}

function ShareSheet({
  trip,
  onClose,
  onAdded,
}: {
  readonly trip: TripDto;
  readonly onClose: () => void;
  /** `friend`: their name, for a friend on the site. */
  readonly onAdded: (id: number, friend: string | null) => void;
}): JSX.Element {
  const change = useTripChange(trip.id);
  const { touch } = useTouch();
  const friends = useFriends();
  const [way, setWay] = useState<'link' | 'friend'>('link');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [picked, setPicked] = useState<string | null>(null);
  const [asked, setAsked] = useState(false);
  const [saving, setSaving] = useState(false);
  // Someone on the trip or following already hears it all.
  const known = new Set([...trip.people.map((p) => p.user.id), ...trip.followers.flatMap((f) => f.friend?.id ?? [])]);
  const list = (friends.data?.friends ?? []).map((f) => f.user).filter((u) => !known.has(u.id));
  const friend = list.find((u) => u.id === picked) ?? null;
  const address = email.trim();
  const badEmail = address !== '' && !looksLikeEmail(address);

  const submit = async (): Promise<void> => {
    setAsked(true);
    let body: FollowerBody;
    if (way === 'friend') {
      if (!friend) return;
      body = { user_id: friend.id };
    } else {
      if (name.trim() === '' || badEmail) return;
      body = { name: name.trim(), ...(address ? { email: address } : {}) };
    }
    setSaving(true);
    const ids: number[] = [];
    const done = await change(async () => {
      const answer = await unwrap(
        api.trips[':tripId'].followers.$post({ param: { tripId: String(trip.id) }, json: body }),
      );
      ids.push(answer.follower.id);
      return answer;
    });
    setSaving(false);
    const [id] = ids;
    if (done !== undefined && id !== undefined) onAdded(id, way === 'friend' ? (friend?.name ?? '') : null);
  };

  return (
    <TripSheet
      title="Let someone follow you"
      onClose={onClose}
      footer={
        <>
          <Button variant="default" style={touch} onClick={onClose}>
            Cancel
          </Button>
          <Button
            style={touch}
            loading={saving}
            disabled={way === 'friend' && friend === null}
            {...(way === 'link' && { leftSection: <IconLink size={18} aria-hidden /> })}
            onClick={() => void submit()}
          >
            {way === 'link' ? 'Make the link' : 'Let them follow'}
          </Button>
        </>
      }
    >
      <Stack gap="md">
        <Text size="sm">
          For someone who isn’t going. They see your own pins, days and check-ins, and the phone and vehicle you gave,
          and nothing of anyone else’s. Pins only you see stay hidden.
        </Text>
        <SegmentedControl
          aria-label="How they follow you"
          fullWidth
          value={way}
          onChange={(next) => {
            setWay(next === 'friend' ? 'friend' : 'link');
            setAsked(false);
          }}
          data={[
            { value: 'link', label: 'Private link' },
            { value: 'friend', label: 'Friend on this site' },
          ]}
          styles={{ label: { ...touch, display: 'flex', alignItems: 'center', justifyContent: 'center' } }}
        />
        {way === 'link' ? (
          <>
            <TextInput
              label="Who is it for?"
              placeholder="Mom"
              description="What you call them. The others on the trip see it if they say they’ve heard from you."
              maxLength={MAX_FOLLOWER_NAME}
              value={name}
              error={asked && name.trim() === '' ? 'Say who it’s for' : null}
              onChange={(e) => {
                setName(e.currentTarget.value);
              }}
            />
            <TextInput
              type="email"
              label="Their email (optional)"
              description="We email them when you reach where you’re staying, head home, get home, or are overdue."
              placeholder="mom@example.com"
              autoComplete="off"
              value={email}
              error={asked && badEmail ? 'That doesn’t look like an email address' : null}
              onChange={(e) => {
                setEmail(e.currentTarget.value);
              }}
            />
            {address !== '' && (
              <Text size="sm" c="dimmed">
                You can add {FOLLOWER_EMAILS_A_DAY} email addresses a day.
              </Text>
            )}
          </>
        ) : friends.isPending ? (
          <Loader role="status" aria-label="Loading your friends" />
        ) : list.length === 0 ? (
          <Text size="sm">
            None of your friends can follow you: they’re on this trip, or follow you already.{' '}
            <AnchorLink to="/friends">Find people on the Friends page</AnchorLink>.
          </Text>
        ) : (
          <Radio.Group
            label="Which friend?"
            description="They see it under Trips, and we email them when you reach where you’re staying, head home, get home, or are overdue."
            value={picked}
            onChange={setPicked}
          >
            <Stack gap={6} mt={4}>
              {list.map((u) => (
                <ChoiceCard
                  key={u.id}
                  value={u.id}
                  icon={<UserAvatar name={u.name} image={u.image} size={24} aria-hidden />}
                  name={u.name}
                />
              ))}
            </Stack>
          </Radio.Group>
        )}
        <Text size="sm" c="dimmed">
          This stops by itself a week after everyone on the trip is home safe.
        </Text>
      </Stack>
    </TripSheet>
  );
}

/** The new link: Send it (the phone's own way), Copy, and what they will see. */
function LinkSheet({
  name,
  email,
  linkKey,
  onClose,
}: {
  readonly name: string;
  readonly email: string | null;
  readonly linkKey: string;
  readonly onClose: () => void;
}): JSX.Element {
  const { touch } = useTouch();
  const clipboard = useClipboard({ timeout: 2000 });
  const url = followUrl(linkKey);
  const canSend = typeof navigator.share === 'function';
  return (
    <TripSheet
      title={`${name} can follow you`}
      onClose={onClose}
      footer={
        <Button variant="default" style={touch} onClick={onClose}>
          Done
        </Button>
      }
    >
      <Stack gap="md">
        <Text size="sm">
          {email === null
            ? `Send this link to ${name}.`
            : `We’re emailing this link to ${email}. You can also send it to ${name} yourself.`}{' '}
          Anyone who has it can open it, so send it only to people you trust.
        </Text>
        <TextInput
          label="The link"
          readOnly
          value={url}
          onFocus={(e) => {
            e.currentTarget.select();
          }}
        />
        <Group gap="xs">
          {canSend && (
            <Button
              leftSection={<IconSend size={18} aria-hidden />}
              style={touch}
              onClick={() => {
                // Closing the phone's own sheet without sending is no failure.
                void navigator.share({ title: 'Follow my trip', url }).catch(() => undefined);
              }}
            >
              Send it
            </Button>
          )}
          <Button
            variant={canSend ? 'default' : 'filled'}
            leftSection={clipboard.copied ? <IconCheck size={18} aria-hidden /> : <IconCopy size={18} aria-hidden />}
            style={touch}
            onClick={() => {
              clipboard.copy(url);
            }}
          >
            {clipboard.copied ? 'Copied' : 'Copy'}
          </Button>
          <Button component="a" href={url} target="_blank" rel="noopener noreferrer" variant="subtle" style={touch}>
            See what {name} sees
          </Button>
        </Group>
        <Text size="sm" c="dimmed">
          It stops working a week after everyone is home safe. You can turn it off sooner under People.
        </Text>
      </Stack>
    </TripSheet>
  );
}
