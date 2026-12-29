import { firstName, MAX_MESSAGE_LENGTH, MAX_REPORT_REASON, tripClock } from '@ga-hunts/api/trip-events';
import { MAX_PHOTO_ALT, MAX_PHOTOS_PER_MESSAGE } from '@ga-hunts/api/photos';
import {
  ActionIcon,
  Alert,
  Anchor,
  Button,
  Center,
  Group,
  Loader,
  Menu,
  Modal,
  Paper,
  Stack,
  Text,
  Textarea,
  TextInput,
} from '@mantine/core';
import {
  IconAlertTriangle,
  IconBell,
  IconBellOff,
  IconClock,
  IconDotsVertical,
  IconDownload,
  IconFlag,
  IconPhotoPlus,
  IconSend,
  IconTrash,
  IconX,
} from '@tabler/icons-react';
import { notifications } from '@mantine/notifications';
import dayjs from 'dayjs';
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type JSX,
  type KeyboardEvent,
} from 'react';
import type { TripEventDto } from '@ga-hunts/api/rpc';
import type { TripDto } from '../../trips/core/plan';
import { listNames } from '../../trips/core/plan';
import { buildTimeline, linkifyParts, seenByLabel } from '../../trips/core/messages';
import { changeUnsent, useUnsent, type StagedPhoto } from '../../trips/drafts';
import { removePendingPhotoUpload, retryPhotoUpload, usePendingPhotoUploads } from '../../trips/photoUploads';
import { shrinkPhoto } from '../../trips/shrink';
import type { WaitingCheckIn } from '../../trips/core/waitingItem';
import {
  useRemoveMessage,
  useReportMessage,
  useSendMessage,
  useTellSeen,
  useToggleMute,
  useTripMessages,
} from '../../trips/useMessages';
import { useOnScreen } from '../../trips/useOnScreen';
import { useTouch } from '../../trips/useTouch';
import type { TripLiveState } from '../../trips/useTripLive';
import { forgetCheckIns } from '../../trips/useWaiting';
import { useBreakpoints } from '../layout/useBreakpoints';
import { QueryErrorAlert } from '../QueryErrorAlert';
import { LineIcon } from './CheckInLines';
import { Faces } from './Faces';
import { QuestionPanel } from './LatePanels';
import { PhotoLightbox, type ShownPhoto } from './PhotoLightbox';
import { SavePhotosModal } from './SavePhotosModal';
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

/** A photo that is still on this device. The browser holds it under an address only while it shows. */
function OwnPhoto({ blob }: { readonly blob: Blob }): JSX.Element {
  const show = useCallback(
    (img: HTMLImageElement | null) => {
      if (!img) return undefined;
      const url = URL.createObjectURL(blob);
      img.src = url;
      return () => {
        URL.revokeObjectURL(url);
      };
    },
    [blob],
  );
  return <img ref={show} alt="" className={classes.stagedThumb} />;
}

/** Every photo there is to look at, oldest first. */
const photosOf = (events: readonly TripEventDto[]): ShownPhoto[] =>
  events
    .filter((e) => e.kind === 'message' && !e.removed)
    .flatMap((e) =>
      e.photos
        .filter((photo) => photo.ready)
        .map((photo) => ({ photo, authorName: e.by?.name ?? e.about.name, at: e.at })),
    );

/** How often the site is told what was seen, until it has it. */
const TELL_AGAIN_MS = 15_000;
/** How long the log stays quiet after earlier messages were put at its top. */
const SETTLE_MS = 1_000;

/**
 * The trip's conversation (trips, stage 3): messages, inline check-ins, overdue notices, read receipts, mute, and composer.
 * What is begun and not sent stays in `drafts.ts`, as this goes with every look at another tab.
 */
export function MessagesTab({
  trip,
  waiting,
  noSignal,
  live,
  onOpenPlan,
  savePhotos = false,
  onPhotosSaved,
}: {
  readonly trip: TripDto;
  readonly waiting: readonly WaitingCheckIn[];
  readonly noSignal: boolean;
  readonly live?: TripLiveState;
  readonly onOpenPlan: () => void;
  /** Opens "Save photos": the reminder email leads there. */
  readonly savePhotos?: boolean;
  /** "Save photos" was closed. */
  readonly onPhotosSaved?: () => void;
}): JSX.Element {
  const { isDesktop } = useBreakpoints();
  const { phone } = useTouch();
  /** The side of a small icon button: a finger's width on phones. */
  const small = phone ? 44 : 28;
  const me = trip.me.user;
  const maker = trip.me.role === 'maker';
  const [initialSeenRev] = useState(trip.me.seen_rev);
  const { text: draft, photos: staged, failed } = useUnsent(me.id, trip.id);
  const setDraft = (text: string): void => {
    changeUnsent(me.id, trip.id, () => ({ text }));
  };
  const setStaged = (to: (photos: readonly StagedPhoto[]) => readonly StagedPhoto[]): void => {
    changeUnsent(me.id, trip.id, ({ photos }) => ({ photos: to(photos) }));
  };
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [shrinking, setShrinking] = useState(false);
  /** The id of the photo that is open large. */
  const [lightbox, setLightbox] = useState<number | null>(null);
  const [saveOpen, setSaveOpen] = useState(false);
  const [reportTarget, setReportTarget] = useState<TripEventDto | null>(null);
  const [reportReason, setReportReason] = useState('');
  const [reportBusy, setReportBusy] = useState(false);
  const [reportError, setReportError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const newDividerRef = useRef<HTMLDivElement>(null);
  const [end, setEnd] = useState<HTMLDivElement | null>(null);
  const composerRef = useRef<HTMLDivElement>(null);
  const scrolledRef = useRef(false);
  const endShows = useOnScreen(end, composerRef);

  const messages = useTripMessages(trip, live?.liveEvents);
  const pendingUploads = usePendingPhotoUploads(trip.id, me.id);
  const sender = useSendMessage(trip, live);
  const removeMessage = useRemoveMessage(trip.id);
  const reportMessage = useReportMessage(trip.id);
  const tellSeen = useTellSeen(trip, live);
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

  const photos = photosOf(messages.events);

  // A screen reader reads what is added to the log. Lines already there (the first load, "Earlier messages") come in at
  // the top and are not news, so the log is quiet until they are in.
  const oldest = messages.events[0]?.id;
  const [settled, setSettled] = useState(oldest);
  useEffect(() => {
    const timer = setTimeout(() => {
      setSettled(oldest);
    }, SETTLE_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [oldest]);
  const quiet = settled !== undefined && settled !== oldest;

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

  // Seen is what someone had on the screen: the end of the list, with the page in front. The site sends no notification for
  // what counts as seen, so it is told no sooner, and again until it has it.
  const { upToRev } = messages;
  const unheard = !noSignal && endShows && upToRev !== null && upToRev > trip.me.seen_rev ? upToRev : null;
  useEffect(() => {
    if (unheard === null) return;
    const say = (): void => {
      tellSeen(unheard);
    };
    say();
    const timer = setInterval(say, TELL_AGAIN_MS);
    window.addEventListener('online', say);
    return () => {
      clearInterval(timer);
      window.removeEventListener('online', say);
    };
  }, [unheard, tellSeen]);

  // Whoever is at the end stays there when another line comes.
  const newest = messages.events.at(-1)?.id;
  const follow = useEffectEvent(() => {
    if (scrolledRef.current && endShows) end?.scrollIntoView({ block: 'nearest' });
  });
  useEffect(() => {
    follow();
  }, [newest]);

  // On initial load, jump to the "New" divider if unread messages exist, otherwise to the bottom.
  useEffect(() => {
    if (scrolledRef.current || messages.loading || !end) return;
    scrolledRef.current = true;
    if (newDividerRef.current) newDividerRef.current.scrollIntoView({ block: 'center' });
    else end.scrollIntoView({ block: 'end' });
  }, [messages.loading, timeline.length, end]);

  /** Without signal, and this trip's messages were never put on the phone. */
  const notHere = noSignal && upToRev === null && messages.events.length === 0;

  const handleFiles = async (event: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const files = [...(event.currentTarget.files ?? [])];
    event.currentTarget.value = '';
    if (files.length === 0) return;
    setPhotoError(null);
    if (staged.length + files.length > MAX_PHOTOS_PER_MESSAGE) {
      setPhotoError(`You can add up to ${String(MAX_PHOTOS_PER_MESSAGE)} photos in one message.`);
      return;
    }
    setShrinking(true);
    try {
      const added: StagedPhoto[] = [];
      for (const file of files) {
        const shrunk = await shrinkPhoto(file);
        added.push({
          ...shrunk,
          localId: `${String(Date.now())}-${Math.random().toString(36).slice(2)}`,
          alt: '',
        });
      }
      setStaged((prev) => [...prev, ...added]);
    } catch (err) {
      setPhotoError(err instanceof Error ? err.message : 'Could not open that photo.');
    } finally {
      setShrinking(false);
    }
  };

  const removeStaged = (localId: string): void => {
    setStaged((prev) => prev.filter((p) => p.localId !== localId));
  };

  const submit = async (): Promise<void> => {
    const text = draft.trim();
    if (text === '' && staged.length === 0) return;
    setDraft('');
    setStaged(() => []);
    setPhotoError(null);
    // One that isn't taken stands in the list, whole, with "Try again".
    if (await sender.send(text, staged)) end?.scrollIntoView({ block: 'end' });
  };

  const submitReport = async (): Promise<void> => {
    const trimmed = reportReason.trim();
    if (!reportTarget || trimmed === '') return;
    setReportBusy(true);
    setReportError(null);
    try {
      await reportMessage(reportTarget.id, trimmed);
      setReportTarget(null);
      setReportReason('');
      notifications.show({ message: 'Report sent. Staff will review this message.' });
    } catch (err) {
      setReportError(err instanceof Error ? err.message : 'Could not send report.');
    } finally {
      setReportBusy(false);
    }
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

      {messages.hasMore && !noSignal && (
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

      {messages.loading && !notHere ? (
        <Center p="md">
          <Loader role="status" aria-label="Loading messages" />
        </Center>
      ) : messages.error && messages.events.length === 0 && !notHere ? (
        <QueryErrorAlert
          title="Could not load messages"
          error={messages.error instanceof Error ? messages.error : new Error('Could not load messages')}
          onRetry={messages.refetch}
        />
      ) : (
        <div role="log" aria-label="Messages" aria-live={quiet ? 'off' : 'polite'} className={classes.log}>
          {notHere ? (
            <Text size="sm" c="dimmed" ta="center" py="md">
              This trip’s messages aren’t on your phone. They show once there is signal.
            </Text>
          ) : (
            timeline.length === 0 &&
            failed.length === 0 && (
              <Text size="sm" c="dimmed" ta="center" py="md">
                No messages yet.
              </Text>
            )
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
                  <Paper key={`ev-${String(event.id)}`} withBorder radius="md" p="sm" className={lateClasses.told}>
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
                  <Text
                    component="time"
                    dateTime={event.at}
                    size="xs"
                    c="dimmed"
                    style={{ flexShrink: 0, marginTop: 2 }}
                  >
                    {tripClock(event.at, new Date(event.at))}
                  </Text>
                </Group>
              );
            }

            // Message group
            return (
              <div key={entry.key} className={`${classes.group} ${entry.own ? classes.groupOwn : ''}`}>
                {!entry.own && (
                  <div aria-hidden style={{ flexShrink: 0, marginTop: 2 }}>
                    <Faces
                      people={[{ id: entry.authorId, name: entry.authorName, image: entry.authorImage }]}
                      size={28}
                    />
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
                          {/* Once a request went out, the site may have it. */}
                          {(refused !== null || (noSignal && !item.item.tried)) && (
                            <Button
                              variant="subtle"
                              color="gray"
                              size="compact-xs"
                              mih={32}
                              onClick={() => {
                                void forgetCheckIns([item.item.client_id]);
                              }}
                            >
                              {refused === null ? 'Remove' : 'Dismiss'}
                            </Button>
                          )}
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
                                <ActionIcon variant="subtle" color="gray" size={small} aria-label="Message options">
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
                              <>
                                {event.photos.length > 0 && (
                                  <div className={classes.photoGrid}>
                                    {event.photos.map((photo) => {
                                      const pending = pendingUploads.get(photo.id);
                                      if (!photo.ready) {
                                        return (
                                          <div
                                            key={photo.id}
                                            className={classes.photoPending}
                                            style={{ aspectRatio: `${String(photo.width)} / ${String(photo.height)}` }}
                                          >
                                            <Text size="xs">{pending?.error ?? 'Photo on its way'}</Text>
                                            {/* Waiting for signal it can be taken back too: its user can't sign out until it went. */}
                                            {pending &&
                                              (pending.error !== null || pending.attempts > 0 || noSignal) && (
                                                <Group gap={6}>
                                                  {pending.error && (
                                                    <Button
                                                      variant="default"
                                                      size="compact-xs"
                                                      onClick={() => {
                                                        void retryPhotoUpload(trip.id, photo.id, me.id);
                                                      }}
                                                    >
                                                      Try again
                                                    </Button>
                                                  )}
                                                  <Button
                                                    variant="subtle"
                                                    color="gray"
                                                    size="compact-xs"
                                                    onClick={() => {
                                                      void removePendingPhotoUpload(trip.id, photo.id);
                                                    }}
                                                  >
                                                    Remove
                                                  </Button>
                                                </Group>
                                              )}
                                          </div>
                                        );
                                      }
                                      const altText =
                                        photo.alt ||
                                        `Photo from ${entry.authorName} at ${tripClock(event.at, new Date(event.at))}`;
                                      return (
                                        <button
                                          key={photo.id}
                                          type="button"
                                          className={classes.photoButton}
                                          aria-label={`Open ${entry.authorName}’s photo`}
                                          onClick={() => {
                                            setLightbox(photo.id);
                                          }}
                                        >
                                          <img
                                            src={`/api/trips/${String(trip.id)}/photos/${String(photo.id)}?size=thumb`}
                                            width={photo.width}
                                            height={photo.height}
                                            loading="lazy"
                                            alt={altText}
                                            className={classes.photoThumb}
                                          />
                                        </button>
                                      );
                                    })}
                                  </div>
                                )}
                                {event.text && <MessageText text={event.text} />}
                              </>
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
                          {!entry.own && !event.removed && !noSignal && (
                            <Menu position="bottom-start" withinPortal>
                              <Menu.Target>
                                <ActionIcon variant="subtle" color="gray" size={small} aria-label="Message options">
                                  <IconDotsVertical size={14} />
                                </ActionIcon>
                              </Menu.Target>
                              <Menu.Dropdown>
                                <Menu.Item
                                  leftSection={<IconFlag size={14} />}
                                  onClick={() => {
                                    setReportError(null);
                                    setReportReason('');
                                    setReportTarget(event);
                                  }}
                                >
                                  Report
                                </Menu.Item>
                                {canRemove && (
                                  <Menu.Item
                                    color="red"
                                    leftSection={<IconTrash size={14} />}
                                    onClick={() => {
                                      void removeMessage(event.id);
                                    }}
                                  >
                                    Remove message
                                  </Menu.Item>
                                )}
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

          {failed.map((item) => (
            <div key={`fail-${item.client_id}`} className={`${classes.group} ${classes.groupOwn}`}>
              <div className={`${classes.bubbles} ${classes.bubblesOwn}`}>
                <div className={`${classes.bubble} ${classes.bubbleOwn} ${classes.bubbleFailed}`}>
                  {item.photos.length > 0 && (
                    <Group gap={6} mb={4}>
                      {item.photos.map((photo) => (
                        <div key={photo.localId} className={classes.stagedThumbWrap}>
                          <OwnPhoto blob={photo.thumb} />
                        </div>
                      ))}
                    </Group>
                  )}
                  {item.text && <MessageText text={item.text} />}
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

          {trip.ended_at !== null && trip.photo_count > 0 && (
            <Paper withBorder radius="md" p="sm" className={classes.saveBanner}>
              <Text size="sm" c="dimmed">
                Messages and photos are deleted 90 days after everyone is home.
              </Text>
              <Button
                variant="default"
                size="compact-sm"
                mih={36}
                leftSection={<IconDownload size={16} aria-hidden />}
                onClick={() => {
                  setSaveOpen(true);
                }}
              >
                Save photos
              </Button>
            </Paper>
          )}

          <div ref={setEnd} className={classes.end} />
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

      <div ref={composerRef} className={classes.composer}>
        {photoError && (
          <Alert
            color="red"
            variant="light"
            mb="xs"
            withCloseButton
            onClose={() => {
              setPhotoError(null);
            }}
          >
            {photoError}
          </Alert>
        )}
        {staged.length > 0 && (
          <div className={classes.stagedStrip}>
            {staged.map((item) => (
              <div key={item.localId} className={classes.stagedItem}>
                <div className={classes.stagedThumbWrap}>
                  <OwnPhoto blob={item.thumb} />
                </div>
                <TextInput
                  style={{ flex: 1 }}
                  size="xs"
                  maxLength={MAX_PHOTO_ALT}
                  aria-label="Add a description"
                  placeholder="Add a description"
                  value={item.alt}
                  onChange={(e) => {
                    const alt = e.currentTarget.value;
                    setStaged((prev) => prev.map((p) => (p.localId === item.localId ? { ...p, alt } : p)));
                  }}
                />
                {/* Beside the photo, not on it: a finger-sized button would cover it. */}
                <ActionIcon
                  size={small}
                  variant="subtle"
                  color="gray"
                  aria-label="Take this photo off"
                  onClick={() => {
                    removeStaged(item.localId);
                  }}
                >
                  <IconX size={16} />
                </ActionIcon>
              </div>
            ))}
            <Text size="xs" c="dimmed">
              Shrunk before it’s sent, and the location your phone hides in it is taken out.
            </Text>
          </div>
        )}
        <div className={classes.composerRow}>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            multiple
            hidden
            onChange={(e) => {
              void handleFiles(e);
            }}
          />
          <ActionIcon
            size={44}
            variant="subtle"
            color="gray"
            aria-label="Add photos"
            loading={shrinking}
            disabled={noSignal}
            onClick={() => {
              fileInputRef.current?.click();
            }}
          >
            <IconPhotoPlus size={20} />
          </ActionIcon>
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
            disabled={(draft.trim() === '' && staged.length === 0) || shrinking}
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

      <PhotoLightbox
        tripId={trip.id}
        photos={photos}
        photoId={lightbox}
        onPhoto={setLightbox}
        onClose={() => {
          setLightbox(null);
        }}
      />
      <SavePhotosModal
        tripId={trip.id}
        tripName={trip.name}
        opened={saveOpen || savePhotos}
        onClose={() => {
          setSaveOpen(false);
          onPhotosSaved?.();
        }}
      />

      <Modal
        opened={reportTarget !== null}
        onClose={() => {
          if (!reportBusy) setReportTarget(null);
        }}
        title="Report message"
        centered
      >
        <Stack gap="sm">
          <Text size="sm" c="dimmed">
            The site’s staff will see only this message, its photo, and your reason — nothing else from the trip.
          </Text>
          <Textarea
            label="Reason"
            placeholder="Say why this shouldn’t be here"
            maxLength={MAX_REPORT_REASON}
            minRows={2}
            autosize
            value={reportReason}
            onChange={(event) => {
              setReportReason(event.currentTarget.value);
            }}
            data-autofocus
          />
          {reportError && (
            <Alert color="red" role="alert">
              <Text size="sm">{reportError}</Text>
            </Alert>
          )}
          <Group justify="flex-end" gap="xs">
            <Button
              variant="default"
              disabled={reportBusy}
              onClick={() => {
                setReportTarget(null);
              }}
            >
              Cancel
            </Button>
            <Button
              color="red"
              loading={reportBusy}
              disabled={reportReason.trim() === ''}
              onClick={() => {
                void submitReport();
              }}
            >
              Send report
            </Button>
          </Group>
        </Stack>
      </Modal>
    </div>
  );
}
