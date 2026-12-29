import {
  Alert,
  Button,
  Center,
  Checkbox,
  Drawer,
  Group,
  Modal,
  SegmentedControl,
  Select,
  Stack,
  Text,
  Textarea,
} from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { notifications } from '@mantine/notifications';
import { useNavigate } from '@tanstack/react-router';
import { MAX_INVITE_NOTE, MAX_INVITE_RECIPIENTS } from '@ga-hunts/api/invites';
import { IconAlertTriangle, IconCircleCheck, IconEyeOff, IconStar, IconX } from '@tabler/icons-react';
import { useState, type JSX, type ReactNode } from 'react';
import { api, unwrap } from '../../api/client';
import { samePageUser } from '../../api/pageUser';
import { useFriends, useFriendsOnHunt } from '../../friends/useFriends';
import { useInviteActions } from '../../friends/useInvites';
import { daysSummary, MAX_DAY_RANGES, rangesOf, type DayRange } from '../../marks/days';
import type { HuntMark, HuntMarkDto, MarkableHunt } from '../../marks/marks';
import { dateRangeLabel, huntTitle } from '../../search/format';
import { todayIso } from '../../search/when';
import { tripsForHunt } from '../../trips/core/newTrip';
import { useTripChange, useTrips } from '../../trips/useTrips';
import { AnchorLink } from '../AnchorLink';
import { UserAvatar } from '../UserAvatar';
import { WhileSameUser } from '../WhileSameUser';
import { DaysPicker } from './DaysPicker';
import { usePlanForm, type PlanChoice } from './usePlanForm';

export interface PlanHuntModalProps {
  /** The hunt (a cluster's first; they share their dates). */
  readonly hunt: MarkableHunt;
  /** Every hunt the plan is for (a cluster card's); default just `hunt`. */
  readonly hunts?: readonly MarkableHunt[];
  /** The sheet's subject; default the hunt's animal and weapon. */
  readonly title?: string;
  /** The current mark (a cluster's shared one); null when unmarked or marked differently. */
  readonly mark: Pick<HuntMarkDto, 'status' | 'days'> | null;
  /** Days to start with instead of the mark's (joining a friend's hunt). */
  readonly initialDays?: readonly DayRange[] | null;
  /** The mark to start with instead of the current one ("Pick days & go" on a shortlisted hunt: Going). */
  readonly initialStatus?: HuntMark;
  /** Whether it offers to put the hunt on a trip (not from a trip's own pages); default yes. */
  readonly trips?: boolean;
  readonly onClose: () => void;
}

/** The Trip field's "New trip…": saving goes on to New trip with this hunt ticked. */
const NEW_TRIP = 'new';

const CHOICES: readonly { readonly value: PlanChoice; readonly label: string; readonly icon: ReactNode }[] = [
  { value: 'going', label: 'Going', icon: <IconCircleCheck size={16} /> },
  { value: 'interested', label: 'Interested', icon: <IconStar size={16} /> },
  { value: 'ignored', label: 'Ignore', icon: <IconEyeOff size={16} /> },
  { value: 'none', label: 'Not marked', icon: <IconX size={16} /> },
];

/**
 * One sheet to plan a hunt: the mark (Going, Interested, Ignore, or none), the days it covers (quick
 * picks or taps, with days already booked on another Going hunt marked and any overlap named before
 * saving), and, when Going on one hunt, a trip to put it on and friends to invite for the same days. Saves in one
 * step. A
 * centred dialog from 48em, a bottom sheet with 44 px targets on phones. Its own module, loaded
 * lazily by the mark buttons: Mantine's date components are large. The plan's state and saving are
 * `usePlanForm`'s, shared with the calendar's small calendar (`PlanPopover`).
 * It opens on public pages too, which stay when someone else signs in: it closes then, with what was picked and written.
 */
export default function PlanHuntModal(props: PlanHuntModalProps): JSX.Element {
  return (
    <WhileSameUser onGone={props.onClose}>
      <PlanSheetForm {...props} />
    </WhileSameUser>
  );
}

function PlanSheetForm({
  hunt,
  hunts,
  title,
  mark,
  initialDays,
  initialStatus,
  trips = true,
  onClose,
}: PlanHuntModalProps): JSX.Element {
  const phone = useMediaQuery('(max-width: 48em)');
  const form = usePlanForm({ hunt, hunts, mark, initialDays, initialStatus });
  const { list, choice, setChoice, picked, start, end, withDays, tooMany, warning } = form;
  const [invitees, setInvitees] = useState<readonly string[]>([]);
  const [note, setNote] = useState('');
  const actions = useInviteActions();
  const today = todayIso();
  // Single hunts only: an invite is about one hunt (the server refuses ended ones).
  const canInvite = choice === 'going' && list.length === 1;
  const navigate = useNavigate();
  const myTrips = useTrips().data;
  const [pickedTrip, setPickedTrip] = useState<string | null>(null);
  const days = picked.length > 0 ? rangesOf(picked) : start !== null && end !== null ? [{ from: start, to: end }] : [];
  const offered = canInvite && trips && myTrips ? tripsForHunt(myTrips, hunt.id, days) : [];
  // Changing the days can take the trip picked off the list.
  const trip = offered.find((t) => String(t.id) === pickedTrip) ?? null;
  const newTrip = canInvite && trips && pickedTrip === NEW_TRIP;
  const changeTrip = useTripChange(trip?.id ?? 0);

  /** Puts the hunt on the trip: for everyone when the user edits it, else for just them. */
  const putOnTrip = async (): Promise<boolean> => {
    if (!trip) return true;
    const done = await changeTrip(
      () =>
        unwrap(
          api.trips[':tripId'].items.$post({
            param: { tripId: String(trip.id) },
            json: { kind: 'hunt', hunt_id: hunt.id, audience: trip.role === 'member' ? 'one' : 'everyone' },
          }),
        ),
      { marks: true },
    );
    if (done) notifications.show({ color: 'green', message: `On your trip: ${trip.name}` });
    return done !== undefined;
  };

  const save = async (): Promise<void> => {
    const stillTheirs = samePageUser();
    const sent = await form.save(async () => {
      if (canInvite && invitees.length > 0) {
        if (!(await actions.send({ huntId: hunt.id, userIds: invitees, days: null, note }))) return false;
        // Sent: a failure after this doesn't send them again.
        setInvitees([]);
        if (!stillTheirs()) return false;
      }
      return putOnTrip();
    });
    if (!sent || !stillTheirs()) return;
    onClose();
    if (newTrip) await navigate({ to: '/trips/new', search: { hunt: hunt.id } });
  };

  const touch = phone ? { minHeight: 44 } : undefined;
  const body = (
    <Stack gap="sm">
      <Text size="sm" c="dimmed">
        {hunt.location_name} · {dateRangeLabel(start, end) ?? 'dates not published'}
        {list.length > 1 ? ` · all ${String(list.length)} hunts` : ''}
      </Text>
      <SegmentedControl
        aria-label="Your mark"
        fullWidth
        size="sm"
        value={choice}
        onChange={(value) => {
          setChoice(value);
        }}
        // Phones: no icons, and each segment as wide as its word, so "Not marked" fits a 320 px screen.
        styles={
          phone
            ? {
                control: { flex: '1 1 auto' },
                label: {
                  minHeight: 44,
                  paddingInline: 6,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                },
              }
            : undefined
        }
        data={CHOICES.map((c) => ({
          value: c.value,
          label: phone ? (
            c.label
          ) : (
            <Center style={{ gap: 6 }}>
              {c.icon}
              <span>{c.label}</span>
            </Center>
          ),
        }))}
      />
      {choice === 'ignored' && (
        <Text size="sm" c="dimmed">
          Ignored hunts leave your searches unless “My marks” shows them.
        </Text>
      )}
      {choice === 'none' && (
        <Text size="sm" c="dimmed">
          Saving clears your mark.
        </Text>
      )}
      {withDays && start !== null && end !== null && (
        <Stack gap={4}>
          <Text size="sm" fw={500}>
            Your days
          </Text>
          <DaysPicker
            start={start}
            end={end}
            value={picked}
            onChange={form.setPicked}
            emptyText="No days picked: the whole hunt."
            booked={form.bookedOn}
            today={today}
            wide={!phone}
            touch={phone}
          />
          {form.anyBooked && choice === 'going' && (
            <Text size="xs" c="dimmed">
              An amber bar marks a day you’re going on another hunt.
            </Text>
          )}
        </Stack>
      )}
      {warning && (
        <Alert color="yellow" icon={<IconAlertTriangle size={18} />} p="xs" role="status">
          <Text size="sm">{warning}</Text>
        </Alert>
      )}
      {tooMany && (
        <Text size="sm" c="red">
          Pick at most {MAX_DAY_RANGES} runs of days.
        </Text>
      )}
      {canInvite && trips && myTrips && (
        <Select
          label="Trip (optional)"
          placeholder="Not on a trip"
          data={[
            ...offered.map((t) => ({ value: String(t.id), label: `${t.name}, ${daysSummary([t])}` })),
            { value: NEW_TRIP, label: 'New trip…' },
          ]}
          value={trip ? String(trip.id) : newTrip ? NEW_TRIP : null}
          onChange={setPickedTrip}
          clearable
          {...(touch ? { styles: { input: touch } } : {})}
        />
      )}
      {canInvite && <InviteFriends hunt={hunt} picked={invitees} onPick={setInvitees} note={note} onNote={setNote} />}
      <Group justify="flex-end" gap="xs">
        <Button variant="default" onClick={onClose} style={touch}>
          Cancel
        </Button>
        <Button
          loading={form.saving}
          disabled={tooMany}
          style={touch}
          onClick={() => {
            void save();
          }}
        >
          {canInvite && invitees.length > 0 ? 'Save and invite' : 'Save'}
        </Button>
      </Group>
    </Stack>
  );
  const heading = `Plan: ${title ?? huntTitle(hunt)}`;
  return phone ? (
    <Drawer
      opened
      onClose={onClose}
      title={heading}
      position="bottom"
      size="auto"
      styles={{ content: { maxHeight: '92dvh' } }}
    >
      {body}
    </Drawer>
  ) : (
    <Modal
      opened
      onClose={onClose}
      title={heading}
      centered
      size="auto"
      styles={{ content: { maxWidth: 'calc(100vw - 16px)' } }}
    >
      {body}
    </Modal>
  );
}

/** Friends to invite when saving as Going: they are invited for the user's days. */
function InviteFriends({
  hunt,
  picked,
  onPick,
  note,
  onNote,
}: {
  readonly hunt: MarkableHunt;
  readonly picked: readonly string[];
  readonly onPick: (ids: readonly string[]) => void;
  readonly note: string;
  readonly onNote: (note: string) => void;
}): JSX.Element {
  const friends = useFriends();
  const on = useFriendsOnHunt(hunt);
  const statusOf = (id: string): string | null =>
    on?.going.some((e) => e.friend.id === id)
      ? 'going'
      : on?.interested.some((e) => e.friend.id === id)
        ? 'interested'
        : null;
  const list = friends.data?.friends ?? [];
  if (friends.isPending) return <Text size="sm">Loading your friends…</Text>;
  if (list.length === 0) {
    return (
      <Text size="sm" c="dimmed">
        No friends to invite yet. <AnchorLink to="/friends">Find people on the Friends page</AnchorLink>.
      </Text>
    );
  }
  return (
    <Stack gap="xs">
      <Checkbox.Group
        label="Invite friends (optional)"
        description={
          picked.length >= MAX_INVITE_RECIPIENTS
            ? `Up to ${String(MAX_INVITE_RECIPIENTS)} friends at a time`
            : 'They’re invited for your days; those who accept are marked Going.'
        }
        value={[...picked]}
        onChange={(next) => {
          onPick(next.slice(0, MAX_INVITE_RECIPIENTS));
        }}
      >
        <Stack gap={6} mt={4} mah={180} style={{ overflowY: 'auto' }}>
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
      {picked.length > 0 && (
        <Textarea
          label="Note (optional)"
          placeholder="Meet at the check station at 5"
          maxLength={MAX_INVITE_NOTE}
          autosize
          minRows={2}
          value={note}
          onChange={(e) => {
            onNote(e.currentTarget.value);
          }}
        />
      )}
    </Stack>
  );
}
