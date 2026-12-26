import { firstName, MAX_MESSAGE_LENGTH, tripClock } from '@ga-hunts/api/trip-events';
import {
  ActionIcon,
  Anchor,
  Button,
  Center,
  Group,
  Loader,
  Menu,
  Paper,
  Stack,
  Text,
  Textarea,
} from '@mantine/core';
import {
  IconAlertTriangle,
  IconBell,
  IconBellOff,
  IconClock,
  IconDotsVertical,
  IconSend,
  IconTrash,
} from '@tabler/icons-react';
import dayjs from 'dayjs';
import { useEffect, useMemo, useRef, useState, type JSX, type KeyboardEvent } from 'react';
import type { TripEventDto } from '@ga-hunts/api/rpc';
import type { TripDto } from '../../trips/core/plan';
import { listNames } from '../../trips/core/plan';
import { buildTimeline, linkifyParts, seenByLabel } from '../../trips/core/messages';
import type { WaitingCheckIn } from '../../trips/core/waitingItem';
import { useMarkSeen, useRemoveMessage, useSendMessage, useToggleMute, useTripMessages } from '../../trips/useMessages';
import type { TripLiveState } from '../../trips/useTripLive';
import { useBreakpoints } from '../layout/useBreakpoints';
import { QueryErrorAlert } from '../QueryErrorAlert';
import { LineIcon } from './CheckInLines';
import { Faces } from './Faces';
import { QuestionPanel } from './LatePanels';
import lateClasses from './LatePanels.module.css';
import classes from './MessagesTab.module.css';

function MessageText({ text }: { readonly text: string }): JSX.Element {
  const parts = useMemo(() => linkifyParts(text), [text]);
  return (
    <Text size="sm" component="div" style={{ overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' }}>
      {parts.map((part, i) =>
        part.href ? (
          <Anchor key={i} href={part.href} target="_blank" rel="noopener noreferrer" underline="always">
            {part.text}
          </Anchor>
        ) : (
          <span key={i}>{part.text}</span>
        ),
      )}
    </Text>
  );
}

/**
 * The trip's conversation (trips, stage 3): messages, inline check-ins, overdue notices, read receipts, mute, and composer.
 * Takes over stage 2's Check-ins tab.
 */
export function MessagesTab({
  trip,
  waiting,
  noSignal,
  live,
  onOpenPlan,
}: {
  readonly trip: TripDto;
  readonly waiting: readonly WaitingCheckIn[];
  readonly noSignal: boolean;
  readonly live?: TripLiveState;
  readonly onOpenPlan: () => void;
}): JSX.Element {
  const { isDesktop } = useBreakpoints();
  const me = trip.me.user;
  const maker = trip.me.role === 'maker';
  const [initialSeenRev] = useState(trip.me.seen_rev);
  const [draft, setDraft] = useState('');
  const newDividerRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const scrolledRef = useRef(false);

  const messages = useTripMessages(trip, live?.liveEvents);
  const sender = useSendMessage(trip, live);
  const removeMessage = useRemoveMessage(trip.id);
  const markSeen = useMarkSeen(trip, live);
  const toggleMute = useToggleMute(trip.id);

  const otherOnline = trip.people.filter(
    (p) => p.status === 'going' && p.user.id !== me.id && (live?.onlineIds.has(p.user.id) ?? false),
  );
  const typingPeople = trip.people.filter(
    (p) => p.status === 'going' && p.user.id !== me.id && (live?.typingIds.has(p.user.id) ?? false),
  );

  const otherNames = trip.people
    .filter((p) => p.status === 'going' && p.user.id !== me.id)
    .map((p) => firstName(p.user.name));
  const placeholder = otherNames.length > 0 ? `Message ${listNames(otherNames)}` : 'Write a message';

  const timeline = useMemo(
    () => buildTimeline(messages.events, waiting, me, initialSeenRev),
    [messages.events, waiting, me, initialSeenRev],
  );

  // Latest own non-removed message `rev` (for "Seen by …").
  const lastOwnMessage = useMemo<TripEventDto | null>(() => {
    let last: TripEventDto | null = null;
    for (const e of messages.events) {
      if (e.kind === 'message' && !e.removed && e.by?.id === me.id) last = e;
    }
    return last;
  }, [messages.events, me.id]);

  const seenLabel = useMemo(
    () => seenByLabel(trip.people, lastOwnMessage?.rev ?? null, me.id),
    [trip.people, lastOwnMessage?.rev, me.id],
  );

  // Advance `seen_rev` whenever visible messages reach a newer `rev`.
  useEffect(() => {
    if (messages.loading || noSignal) return;
    const maxRev = Math.max(trip.rev, ...messages.events.map((e) => e.rev));
    if (maxRev > trip.me.seen_rev) markSeen(maxRev);
  }, [messages.loading, messages.events, noSignal, trip.rev, trip.me.seen_rev, markSeen]);

  // On initial load, jump to the "New" divider if unread messages exist, otherwise to the bottom.
  useEffect(() => {
    if (scrolledRef.current || messages.loading) return;
    scrolledRef.current = true;
    const target = newDividerRef.current ?? bottomRef.current;
    target?.scrollIntoView({ block: 'end' });
  }, [messages.loading, timeline.length]);

  const submit = async (): Promise<void> => {
    const text = draft.trim();
    if (text === '') return;
    setDraft('');
    const ok = await sender.send(text);
    if (!ok) return;
    bottomRef.current?.scrollIntoView({ block: 'end' });
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (isDesktop && event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void submit();
    }
  };

  return (
    <div className={classes.root}>
      {/* The question always comes first: writing a message never answers it or ends an alarm. */}
      {trip.question && (
        <QuestionPanel
          key={`${trip.question.at} ${String(trip.question.step)}`}
          trip={trip}
          question={trip.question}
          now={new Date()}
        />
      )}

      <Group justify="space-between" gap="xs" wrap="wrap">
        <Stack gap={2}>
          <Text size="xs" c="dimmed">
            Only people on the trip see messages.
          </Text>
          {otherOnline.length > 0 && (
            <div className={classes.onlineRow}>
              <span className={classes.onlineDot} aria-hidden />
              <Text size="xs" c="dimmed">
                Online: {listNames(otherOnline.map((p) => firstName(p.user.name)))}
              </Text>
            </div>
          )}
        </Stack>
        <Button
          variant="subtle"
          size="compact-sm"
          mih={36}
          leftSection={trip.muted ? <IconBellOff size={16} aria-hidden /> : <IconBell size={16} aria-hidden />}
          disabled={noSignal}
          aria-pressed={trip.muted}
          onClick={() => {
            void toggleMute(!trip.muted);
          }}
        >
          {trip.muted ? 'Muted' : 'Mute this trip'}
        </Button>
      </Group>

      {messages.hasMore && (
        <Center>
          <Button
            variant="default"
            size="compact-sm"
            mih={36}
            loading={messages.loadingEarlier}
            onClick={() => {
              void messages.loadEarlier();
            }}
          >
            Earlier messages
          </Button>
        </Center>
      )}

      {messages.loading ? (
        <Center p="md">
          <Loader role="status" aria-label="Loading messages" />
        </Center>
      ) : messages.error && messages.events.length === 0 ? (
        <QueryErrorAlert
          title="Could not load messages"
          error={messages.error instanceof Error ? messages.error : new Error('Could not load messages')}
          onRetry={messages.refetch}
        />
      ) : (
        <div role="log" aria-label="Messages" aria-live="polite" className={classes.log}>
          {timeline.length === 0 && sender.failed.length === 0 && (
            <Text size="sm" c="dimmed" ta="center" py="md">
              No messages yet.
            </Text>
          )}

          {timeline.map((entry) => {
            if (entry.kind === 'day') {
              return (
                <Text key={`day-${entry.day}`} size="xs" fw={600} c="dimmed" className={classes.dayHeader}>
                  {dayjs(entry.day).format('dddd, MMM D')}
                </Text>
              );
            }
            if (entry.kind === 'new') {
              return (
                <div key="new-divider" ref={newDividerRef} className={classes.newDivider}>
                  New
                </div>
              );
            }
            if (entry.kind === 'event') {
              const { event } = entry;
              if (event.kind === 'told') {
                return (
                  <Paper
                    key={`ev-${String(event.id)}`}
                    withBorder
                    radius="md"
                    p="sm"
                    className={lateClasses.told}
                  >
                    <Group align="flex-start" gap="xs" wrap="nowrap">
                      <IconAlertTriangle size={18} aria-hidden style={{ flexShrink: 0, marginTop: 2 }} />
                      <Stack gap={6} style={{ flex: 1, minWidth: 0 }}>
                        <Group justify="space-between" gap="xs" wrap="nowrap">
                          <Text size="sm" fw={700} style={{ overflowWrap: 'anywhere' }}>
                            {event.text}
                          </Text>
                          <Text component="time" dateTime={event.at} size="xs" c="dimmed" style={{ flexShrink: 0 }}>
                            {tripClock(event.at, new Date(event.at))}
                          </Text>
                        </Group>
                        <Button
                          variant="default"
                          size="compact-sm"
                          mih={36}
                          style={{ alignSelf: 'flex-start' }}
                          onClick={onOpenPlan}
                        >
                          What to do
                        </Button>
                      </Stack>
                    </Group>
                  </Paper>
                );
              }
              return (
                <Group key={`ev-${String(event.id)}`} gap="sm" wrap="nowrap" align="flex-start">
                  <LineIcon kind={event.kind} />
                  <Stack gap={0} style={{ minWidth: 0, flex: 1 }}>
                    <Text size="sm" style={{ overflowWrap: 'anywhere' }}>
                      {event.text}
                    </Text>
                    {event.received_at && (
                      <Text size="xs" c="dimmed">
                        The phone had no signal until {tripClock(event.received_at, new Date(event.at))}.
                      </Text>
                    )}
                    {event.note && (
                      <Text size="sm" c="dimmed" style={{ overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' }}>
                        “{event.note}”
                      </Text>
                    )}
                  </Stack>
                  <Text component="time" dateTime={event.at} size="xs" c="dimmed" style={{ flexShrink: 0, marginTop: 2 }}>
                    {tripClock(event.at, new Date(event.at))}
                  </Text>
                </Group>
              );
            }

            // Message group
            return (
              <div
                key={entry.key}
                className={`${classes.group} ${entry.own ? classes.groupOwn : ''}`}
              >
                {!entry.own && (
                  <div aria-hidden style={{ flexShrink: 0, marginTop: 2 }}>
                    <Faces people={[{ id: entry.authorId, name: entry.authorName, image: entry.authorImage }]} size={28} />
                  </div>
                )}
                <div className={`${classes.bubbles} ${entry.own ? classes.bubblesOwn : classes.bubblesOther}`}>
                  {!entry.own && (
                    <Text size="xs" fw={600} c="dimmed">
                      {entry.authorName}
                    </Text>
                  )}
                  {entry.items.map((item) => {
                    if (item.kind === 'waiting') {
                      const refused = item.item.refused;
                      return (
                        <div
                          key={`w-${item.item.client_id}`}
                          className={`${classes.bubble} ${classes.bubbleOwn} ${refused ? classes.bubbleFailed : ''}`}
                        >
                          <MessageText text={item.text} />
                          <Group gap={4} mt={2} wrap="nowrap">
                            <IconClock size={12} aria-hidden />
                            <Text size="xs" c={refused ? 'red' : 'dimmed'}>
                              {refused ?? (noSignal || !item.item.tried ? 'Waiting for signal' : 'Sending')}
                            </Text>
                          </Group>
                        </div>
                      );
                    }
                    const { event, sentLate } = item;
                    const canRemove = !event.removed && (event.by?.id === me.id || maker);
                    const isLastOwn = lastOwnMessage?.id === event.id;
                    return (
                      <Stack key={`m-${String(event.id)}`} gap={2} align={entry.own ? 'flex-end' : 'flex-start'}>
                        <div className={classes.bubbleRow}>
                          {entry.own && canRemove && !noSignal && (
                            <Menu position="bottom-end" withinPortal>
                              <Menu.Target>
                                <ActionIcon
                                  variant="subtle"
                                  color="gray"
                                  size={28}
                                  aria-label="Message options"
                                >
                                  <IconDotsVertical size={14} />
                                </ActionIcon>
                              </Menu.Target>
                              <Menu.Dropdown>
                                <Menu.Item
                                  color="red"
                                  leftSection={<IconTrash size={14} />}
                                  onClick={() => {
                                    void removeMessage(event.id);
                                  }}
                                >
                                  Remove message
                                </Menu.Item>
                              </Menu.Dropdown>
                            </Menu>
                          )}
                          <div
                            className={`${classes.bubble} ${entry.own ? classes.bubbleOwn : ''} ${
                              event.removed ? classes.bubbleRemoved : ''
                            }`}
                          >
                            {event.removed ? (
                              <Text size="sm">Message removed</Text>
                            ) : (
                              <MessageText text={event.text} />
                            )}
                            <Group gap={6} mt={2} justify={entry.own ? 'flex-end' : 'flex-start'}>
                              <Text component="time" dateTime={event.at} size="xs" c="dimmed">
                                {tripClock(event.at, new Date(event.at))}
                              </Text>
                              {sentLate && !event.removed && (
                                <Text size="xs" c="dimmed">
                                  Sent late
                                </Text>
                              )}
                            </Group>
                          </div>
                          {!entry.own && canRemove && !noSignal && (
                            <Menu position="bottom-start" withinPortal>
                              <Menu.Target>
                                <ActionIcon
                                  variant="subtle"
                                  color="gray"
                                  size={28}
                                  aria-label="Message options"
                                >
                                  <IconDotsVertical size={14} />
                                </ActionIcon>
                              </Menu.Target>
                              <Menu.Dropdown>
                                <Menu.Item
                                  color="red"
                                  leftSection={<IconTrash size={14} />}
                                  onClick={() => {
                                    void removeMessage(event.id);
                                  }}
                                >
                                  Remove message
                                </Menu.Item>
                              </Menu.Dropdown>
                            </Menu>
                          )}
                        </div>
                        {isLastOwn && seenLabel && (
                          <Text size="xs" c="dimmed">
                            {seenLabel}
                          </Text>
                        )}
                      </Stack>
                    );
                  })}
                </div>
              </div>
            );
          })}

          {sender.failed.map((item) => (
            <div key={`fail-${item.client_id}`} className={`${classes.group} ${classes.groupOwn}`}>
              <div className={`${classes.bubbles} ${classes.bubblesOwn}`}>
                <div className={`${classes.bubble} ${classes.bubbleOwn} ${classes.bubbleFailed}`}>
                  <MessageText text={item.text} />
                  <Text size="xs" c="red" mt={4}>
                    {item.message}
                  </Text>
                  <Group gap="xs" mt={4}>
                    <Button
                      variant="default"
                      size="compact-xs"
                      mih={32}
                      onClick={() => {
                        void sender.retry(item);
                      }}
                    >
                      Try again
                    </Button>
                    <Button
                      variant="subtle"
                      color="gray"
                      size="compact-xs"
                      mih={32}
                      onClick={() => {
                        sender.dismiss(item.client_id);
                      }}
                    >
                      Dismiss
                    </Button>
                  </Group>
                </div>
              </div>
            </div>
          ))}

          <div ref={bottomRef} />
        </div>
      )}

      {/* Outside the polite log so screen readers can find who is typing without interrupting messages. */}
      {typingPeople.length > 0 && (
        <div className={classes.typingRow} aria-live="off">
          <div aria-hidden>
            <Faces people={typingPeople.map((p) => p.user)} size={24} />
          </div>
          <span className={classes.typingDots} aria-hidden>
            <span className={classes.typingDot} />
            <span className={classes.typingDot} />
            <span className={classes.typingDot} />
          </span>
          <Text size="xs" c="dimmed">
            {listNames(typingPeople.map((p) => firstName(p.user.name)))} {typingPeople.length === 1 ? 'is' : 'are'}{' '}
            typing
          </Text>
        </div>
      )}

      <div className={classes.composer}>
        <div className={classes.composerRow}>
          <Textarea
            style={{ flex: 1 }}
            autosize
            minRows={1}
            maxRows={4}
            maxLength={MAX_MESSAGE_LENGTH}
            aria-label="Message"
            placeholder={placeholder}
            value={draft}
            onChange={(event) => {
              const value = event.currentTarget.value;
              setDraft(value);
              if (value.trim() !== '') live?.sendTyping();
            }}
            onKeyDown={onKeyDown}
          />
          <ActionIcon
            size={44}
            variant="filled"
            aria-label="Send"
            disabled={draft.trim() === ''}
            onClick={() => {
              void submit();
            }}
          >
            <IconSend size={20} />
          </ActionIcon>
        </div>
        {trip.muted && (
          <Text size="xs" c="dimmed" mt={4}>
            Message notifications are muted. Overdue safety notices still come through.
          </Text>
        )}
      </div>
    </div>
  );
}
