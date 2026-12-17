import {
  Alert,
  Button,
  Center,
  Checkbox,
  Drawer,
  Group,
  Modal,
  SegmentedControl,
  Stack,
  Text,
  Textarea,
} from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { MAX_INVITE_NOTE, MAX_INVITE_RECIPIENTS } from '@ga-hunts/api/invites';
import { IconAlertTriangle, IconCircleCheck, IconEyeOff, IconStar, IconX } from '@tabler/icons-react';
import dayjs from 'dayjs';
import { useMemo, useState, type JSX, type ReactNode } from 'react';
import { goingDays, overlapHunt, overlaps, overlapText } from '../../calendar/conflicts';
import { useFriends, useFriendsOnHunt } from '../../friends/useFriends';
import { useInviteActions } from '../../friends/useInvites';
import { daysOf, MAX_DAY_RANGES, rangesOf, wholeHunt, type DayRange } from '../../marks/days';
import { markDays, type HuntMark, type HuntMarkDto, type MarkableHunt } from '../../marks/marks';
import { useMyMarks, useSetMarks } from '../../marks/useMarks';
import { dateRangeLabel, huntTitle } from '../../search/format';
import { AnchorLink } from '../AnchorLink';
import { UserAvatar } from '../UserAvatar';
import { DaysPicker } from './DaysPicker';

export interface PlanHuntModalProps {
  /** The hunt (a cluster's first; they share their dates). */
  readonly hunt: MarkableHunt;
  /** Every hunt the plan is for (a cluster card's); default just `hunt`. */
  readonly hunts?: readonly MarkableHunt[];
  /** The sheet's subject; default the hunt's animal and weapon. */
  readonly title?: string;
  /** The current mark (a cluster's shared one); null when unmarked or marked differently. */
  readonly mark: Pick<HuntMarkDto, 'status' | 'days'> | null;
  /** Days to start with instead of the mark's (joining a friend's trip). */
  readonly initialDays?: readonly DayRange[] | null;
  /** The mark to start with instead of the current one ("Pick days & go" on a shortlisted hunt: Going). */
  readonly initialStatus?: HuntMark;
  readonly onClose: () => void;
}

/** The status choice: Going, Interested, Ignore, or no mark. */
type Choice = HuntMark | 'none';

const CHOICES: readonly { readonly value: Choice; readonly label: string; readonly icon: ReactNode }[] = [
  { value: 'going', label: 'Going', icon: <IconCircleCheck size={16} /> },
  { value: 'interested', label: 'Interested', icon: <IconStar size={16} /> },
  { value: 'ignored', label: 'Ignore', icon: <IconEyeOff size={16} /> },
  { value: 'none', label: 'Not marked', icon: <IconX size={16} /> },
];

/**
 * One sheet to plan a hunt: the mark (Going, Interested, Ignore, or none), the days it covers (quick
 * picks or taps, with days already booked on another Going hunt marked and any overlap named before
 * saving), and, when Going on one hunt, friends to invite for the same days. Saves in one step. A
 * centred dialog from 48em, a bottom sheet with 44 px targets on phones. Its own module, loaded
 * lazily by the mark buttons: Mantine's date components are large.
 */
export default function PlanHuntModal({
  hunt,
  hunts,
  title,
  mark,
  initialDays,
  initialStatus,
  onClose,
}: PlanHuntModalProps): JSX.Element {
  const phone = useMediaQuery('(max-width: 48em)');
  const list = useMemo(() => hunts ?? [hunt], [hunts, hunt]);
  const setMarks = useSetMarks();
  const { marks } = useMyMarks();
  const [choice, setChoice] = useState<Choice>(initialStatus ?? mark?.status ?? 'going');
  const [picked, setPicked] = useState<readonly string[]>(() => daysOf(initialDays ?? markDays(mark) ?? []));
  const [invitees, setInvitees] = useState<readonly string[]>([]);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const actions = useInviteActions();

  const start = hunt.start_date;
  const end = hunt.end_date;
  const dated = start !== null && end !== null;
  const withDays = (choice === 'going' || choice === 'interested') && dated;
  const ranges = rangesOf(picked);
  const whole = dated ? wholeHunt(start, end) : [];
  const tooMany = ranges.length > MAX_DAY_RANGES;
  const today = dayjs().format('YYYY-MM-DD');
  // Single hunts only: an invite is about one hunt (the server refuses ended ones).
  const canInvite = choice === 'going' && list.length === 1;

  const exclude = useMemo(() => new Set(list.map((h) => h.id)), [list]);
  const booked = useMemo(() => goingDays(marks, exclude), [marks, exclude]);
  const shared = choice === 'going' && dated ? overlaps(marks, exclude, picked.length > 0 ? picked : whole) : [];
  const warning = overlapText(shared);

  const save = async (): Promise<void> => {
    setSaving(true);
    const status = choice === 'none' ? null : choice;
    // Nothing picked, or every day, is the whole hunt.
    const days = picked.length === 0 || picked.length === whole.length ? null : ranges;
    const ok = await setMarks(list, status, withDays ? days : undefined);
    const sent =
      ok && canInvite && invitees.length > 0
        ? await actions.send({ huntId: hunt.id, userIds: invitees, days: null, note })
        : ok;
    setSaving(false);
    if (sent) onClose();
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
      {withDays && (
        <Stack gap={4}>
          <Text size="sm" fw={500}>
            Your days
          </Text>
          <DaysPicker
            start={start}
            end={end}
            value={picked}
            onChange={setPicked}
            emptyText="No days picked: the whole hunt."
            booked={(day) => {
              const on = booked.get(day);
              return on ? `Going: ${on.map(overlapHunt).join(', ')}` : null;
            }}
            today={today}
            wide={!phone}
            touch={phone}
          />
          {booked.size > 0 && choice === 'going' && (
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
      {canInvite && <InviteFriends hunt={hunt} picked={invitees} onPick={setInvitees} note={note} onNote={setNote} />}
      <Group justify="flex-end" gap="xs">
        <Button variant="default" onClick={onClose} style={touch}>
          Cancel
        </Button>
        <Button
          loading={saving}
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
