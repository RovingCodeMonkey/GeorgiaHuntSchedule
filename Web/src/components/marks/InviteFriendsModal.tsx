import '@mantine/dates/styles.css';
import { Button, Checkbox, Group, Modal, Stack, Text, Textarea } from '@mantine/core';
import { DatePicker, type DatesRangeValue } from '@mantine/dates';
import { MAX_INVITE_NOTE, MAX_INVITE_RECIPIENTS } from '@ga-hunts/api/invites';
import { useState, type JSX } from 'react';
import type { HuntDto } from '../../api/client';
import { markDays, type HuntMarkDto } from '../../marks/marks';
import { useFriends, useFriendsOnHunt } from '../../friends/useFriends';
import { useInviteActions } from '../../friends/useInvites';
import { dateRangeLabel, daysLabel, huntTitle } from '../../search/format';
import { AnchorLink } from '../AnchorLink';
import { UserAvatar } from '../UserAvatar';

export interface InviteFriendsModalProps {
  readonly hunt: HuntDto;
  /** The user's own Going mark: its days bound the invite's. */
  readonly mark: HuntMarkDto;
  readonly onClose: () => void;
}

/**
 * Invites friends to a hunt the user is going on, for all of their days or fewer. Its own module,
 * loaded lazily by `MarkButton`: Mantine's date components are large and most visits never invite.
 */
export default function InviteFriendsModal({ hunt, mark, onClose }: InviteFriendsModalProps): JSX.Element {
  const friends = useFriends();
  const on = useFriendsOnHunt(hunt);
  const actions = useInviteActions();
  const own = markDays(mark);
  const start = own?.from ?? hunt.start_date ?? undefined;
  const end = own?.to ?? hunt.end_date ?? undefined;
  const [picked, setPicked] = useState<readonly string[]>([]);
  const [range, setRange] = useState<DatesRangeValue<string>>([null, null]);
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const [from, to] = range;
  const days = from && to ? { from, to } : null;
  const statusOf = (id: string): string | null =>
    on?.going.some((e) => e.friend.id === id)
      ? 'going'
      : on?.interested.some((e) => e.friend.id === id)
        ? 'interested'
        : null;
  const ownLabel = own
    ? daysLabel(own.from, own.to)
    : (dateRangeLabel(hunt.start_date, hunt.end_date) ?? 'the whole hunt');
  const list = friends.data?.friends ?? [];

  return (
    <Modal opened onClose={onClose} title={`Invite friends: ${huntTitle(hunt)}`} centered size="md">
      <Stack gap="sm">
        <Text size="sm" c="dimmed">
          {hunt.location_name} · you’re going {own ? daysLabel(own.from, own.to) : 'for the whole hunt'}. Friends who
          accept are marked Going for the days you pick.
        </Text>
        {friends.isPending ? (
          <Text size="sm">Loading your friends…</Text>
        ) : list.length === 0 ? (
          <Text size="sm">
            No friends yet. <AnchorLink to="/friends">Find people on the Friends page</AnchorLink>.
          </Text>
        ) : (
          <Checkbox.Group
            label="Friends"
            description={
              picked.length >= MAX_INVITE_RECIPIENTS
                ? `Up to ${String(MAX_INVITE_RECIPIENTS)} friends at a time`
                : undefined
            }
            value={[...picked]}
            onChange={(next) => {
              setPicked(next.slice(0, MAX_INVITE_RECIPIENTS));
            }}
          >
            <Stack gap={6} mt={4} mah={220} style={{ overflowY: 'auto' }}>
              {list.map(({ user }) => {
                const status = statusOf(user.id);
                return (
                  <Checkbox
                    key={user.id}
                    value={user.id}
                    // At the cap, only the friends already picked can change.
                    disabled={picked.length >= MAX_INVITE_RECIPIENTS && !picked.includes(user.id)}
                    label={
                      <Group gap="xs" wrap="nowrap">
                        {/* The initials would otherwise become part of the checkbox's name ("LW Lee Woods"). */}
                        <span aria-hidden style={{ display: 'contents' }}>
                          <UserAvatar name={user.name} image={user.image} size={24} />
                        </span>
                        <Text size="sm">{user.name}</Text>
                        {status && (
                          <Text size="xs" c="dimmed">
                            {status}
                          </Text>
                        )}
                      </Group>
                    }
                  />
                );
              })}
            </Stack>
          </Checkbox.Group>
        )}
        {start && end && (
          <Stack gap={4}>
            <Text size="sm" fw={500}>
              Days
            </Text>
            <Text size="xs" c="dimmed">
              All your days ({ownLabel}) unless you pick fewer.
            </Text>
            <Group justify="center">
              <DatePicker
                type="range"
                allowSingleDateInRange
                value={range}
                onChange={(next) => {
                  setRange([next[0] ?? null, next[1] ?? null]);
                }}
                minDate={start}
                maxDate={end}
                defaultDate={start}
              />
            </Group>
            <Group justify="space-between">
              <Text size="sm" aria-live="polite">
                {days ? `Inviting for ${daysLabel(days.from, days.to)}` : `Inviting for all your days`}
              </Text>
              {(from ?? to) && (
                <Button
                  size="compact-xs"
                  variant="subtle"
                  onClick={() => {
                    setRange([null, null]);
                  }}
                >
                  All my days
                </Button>
              )}
            </Group>
          </Stack>
        )}
        <Textarea
          label="Note (optional)"
          placeholder="Meet at the check station at 5"
          maxLength={MAX_INVITE_NOTE}
          autosize
          minRows={2}
          value={note}
          onChange={(e) => {
            setNote(e.currentTarget.value);
          }}
        />
        <Group justify="flex-end" gap="xs">
          <Button variant="default" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={sending}
            disabled={picked.length === 0 || (from !== null && to === null)}
            onClick={() => {
              setSending(true);
              void actions.send({ huntId: hunt.id, userIds: picked, days, note }).then((ok) => {
                setSending(false);
                if (ok) onClose();
              });
            }}
          >
            {picked.length > 1 ? `Invite ${String(picked.length)} friends` : 'Invite'}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
