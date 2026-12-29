import '@mantine/core/styles/Tabs.layer.css';
import { easternTime, startsBy, tripClock } from '@ga-hunts/api/trip-events';
import {
  ActionIcon,
  Badge,
  Box,
  Button,
  Center,
  Group,
  Loader,
  Menu,
  ScrollArea,
  Skeleton,
  Stack,
  Tabs,
  Text,
  Title,
} from '@mantine/core';
import {
  IconCalendarPlus,
  IconCircleCheck,
  IconDots,
  IconDoorExit,
  IconMapPinPlus,
  IconPencil,
  IconPlus,
  IconShare,
  IconTrash,
} from '@tabler/icons-react';
import { useQueryClient } from '@tanstack/react-query';
import { getRouteApi, useNavigate } from '@tanstack/react-router';
import { lazy, Suspense, useEffect, useMemo, useRef, useState, type JSX } from 'react';
import { ApiError, api, unwrap } from '../../api/client';
import { useAreaLands } from '../../api/queries';
import { useMe } from '../../auth/session';
import { AnchorLink } from '../../components/AnchorLink';
import { ButtonLink } from '../../components/ButtonLink';
import { PlanSheet } from '../../components/calendar/PlanSheet';
import { usePlanSheet } from '../../components/calendar/usePlanSheet';
import { EmptyState } from '../../components/EmptyState';
import { BackShell } from '../../components/layout/BackShell';
import layout from '../../components/layout/layout.module.css';
import { useBreakpoints } from '../../components/layout/useBreakpoints';
import { QueryErrorAlert } from '../../components/QueryErrorAlert';
import CheckInSheet from '../../components/trips/CheckInSheet';
import { Faces } from '../../components/trips/Faces';
import { FollowedTrip } from '../../components/trips/FollowedTrip';
import { FollowersSheet } from '../../components/trips/Followers';
import { TripHeardSheet } from '../../components/trips/HeardSheet';
import { MissingPanel, QuestionPanel } from '../../components/trips/LatePanels';
import { PhoneSaidHome } from '../../components/trips/PhoneSaidHome';
import { OverdueInfoSheet } from '../../components/trips/OverdueInfo';
import { InviteFriendsSheet, LeaveTripModal, PeopleTab, YourDatesSheet } from '../../components/trips/PeopleTab';
import { PinCard } from '../../components/trips/PinCard';
import type { PlacedSpot } from '../../components/trips/PinPlacer';
import { PinSheet, type PinStart } from '../../components/trips/PinSheet';
import { RightNow } from '../../components/trips/RightNow';
import { DayRow, TripPlan } from '../../components/trips/TripPlan';
import { AddToTripSheet, DeleteTripModal, TripInfoSheet } from '../../components/trips/TripSheets';
import { WaitingPanel } from '../../components/trips/WaitingPanel';
import { useDocumentTitle } from '../../hooks/useDocumentTitle';
import { useFullscreenMapDialog } from '../../hooks/useFullscreenMapDialog';
import { huntOfMark } from '../../marks/marks';
import { useMarkLookup } from '../../marks/useMarks';
import { NotifyCard } from '../../notify/NotifyCard';
import { onFor, phoneSaidHome, showsRightNow, statusFor } from '../../trips/core/checkIn';
import { areaAt } from '../../trips/core/geo';
import { downloadTripCalendar } from '../../trips/ics';
import {
  namesOf,
  ownDates,
  pageDays,
  planOn,
  tripDatesLabel,
  tripLandIds,
  waitingLabel,
  type Stop,
  type TripDto,
  type TripPersonDto,
  type TripPlanDto,
} from '../../trips/core/plan';
import { sunLabel } from '../../trips/core/sun';
import { waitingCheckInsFor, waitingCountsText, waitingMessagesFor, withWaiting } from '../../trips/core/waiting';
import type { WaitingCheckIn } from '../../trips/core/waitingItem';
import { sayNeedsSignal, useNoSignal } from '../../trips/useNoSignal';
import { useNow } from '../../trips/useNow';
import { useOpenedByNotice } from '../../trips/useOpenedByNotice';
import { useTripLiveConnection } from '../../trips/useTripLive';
import { TRIP_KEY, useTrip, useTripChange } from '../../trips/useTrips';
import { useWaitingCheckIns } from '../../trips/useWaiting';
import classes from '../AreaPage.module.css';
import { TripInvitePage } from './TripInvitePage';

const TripMap = lazy(() => import('../../components/trips/TripMap'));
const PinPlacer = lazy(() => import('../../components/trips/PinPlacer'));
const MessagesTab = lazy(async () => ({ default: (await import('../../components/trips/MessagesTab')).MessagesTab }));

const route = getRouteApi('/signed-in/trips/$tripId');

/** "Add a pin": first where (the map), then what (the sheet). */
type Adding =
  | {
      readonly step: 'place';
      readonly initial: PlacedSpot | null;
      readonly plan: TripPlanDto | null;
      readonly start?: PinStart;
    }
  | { readonly step: 'sheet'; readonly spot: PlacedSpot; readonly plan: TripPlanDto | null; readonly start?: PinStart };

/** A place to stay for just this user, on all their nights. */
const OWN_PLACE: PinStart = { kind: 'tent', audience: 'one', days: null };

type Sheet =
  'info' | 'add' | 'delete' | 'leave' | 'dates' | 'invite' | 'overdue-info' | 'check-in' | 'home' | 'follow' | null;

/**
 * One trip (`/trips/$tripId`): its map and plan, day by day, and its people; for someone invited, the page where they
 * answer.
 */
export function TripPage(): JSX.Element {
  const { tripId } = route.useParams();
  const id = Number(tripId);
  return Number.isInteger(id) && id > 0 ? <TripView key={id} id={id} /> : <TripMissing removed={false} />;
}

function TripView({ id }: { readonly id: number }): JSX.Element {
  const trip = useTrip(id);
  /** While the page was open: whoever isn't signed in never gets here. */
  const signedOut = useMe().data?.user === null;
  const noSignal = useNoSignal();
  const waiting = useWaitingCheckIns();
  const now = useNow();
  useDocumentTitle((signedOut ? null : trip.data?.name) ?? 'Trip');
  if (signedOut) {
    return (
      <BackShell
        title=""
        back="trips"
        share={false}
        body={
          <EmptyState
            title="You’re signed out"
            action={
              <ButtonLink to="/login" search={{ redirect: `/trips/${String(id)}` }}>
                Sign in
              </ButtonLink>
            }
          >
            Your sign-in ended, here or on another device. Sign in again to see this trip. What waits on this phone goes
            then.
          </EmptyState>
        }
      />
    );
  }
  if (trip.error instanceof ApiError && trip.error.status === 404) {
    // Not on it, but perhaps following someone who is. Or it was here a moment ago: they were removed while looking at it,
    // or it was deleted.
    return <FollowedTrip tripId={id} missing={<TripMissing removed was={trip.data !== undefined} />} />;
  }
  if (trip.error && !trip.data) {
    return (
      <BackShell
        title="Trip"
        back="trips"
        share={false}
        body={
          <Box p="md">
            <QueryErrorAlert title="Could not load this trip" error={trip.error} onRetry={() => void trip.refetch()} />
          </Box>
        }
      />
    );
  }
  if (!trip.data) {
    return (
      <BackShell
        title=""
        back="trips"
        share={false}
        body={
          noSignal ? (
            <EmptyState title="This trip isn’t on your phone" action={<AnchorLink to="/trips">Your trips</AnchorLink>}>
              Only trips that are on, or start within a week, open without signal.
            </EmptyState>
          ) : (
            <Center p="xl">
              <Loader role="status" aria-label="Loading the trip" />
            </Center>
          )
        }
      />
    );
  }
  if (trip.data.me.status === 'invited') return <TripInvitePage trip={trip.data} me={trip.data.me.user.id} />;
  const asOf = tripClock(new Date(trip.dataUpdatedAt).toISOString(), now);
  const queued = waitingCheckInsFor(waiting, trip.data);
  const queuedMessages = waitingMessagesFor(waiting, trip.data);
  const waitingCount = waitingCountsText(queued.length, queuedMessages.length);
  return (
    <TripLoaded
      // With what this user said last, although it is still on the phone.
      trip={withWaiting(trip.data, queued)}
      given={trip.data}
      queued={queued}
      queuedMessages={queuedMessages}
      noSignal={
        noSignal
          ? `No signal. This is your trip as it was at ${asOf}.${waitingCount ? ` ${waitingCount}` : ''} You can check in; changing the trip needs signal.`
          : null
      }
    />
  );
}

function TripLoaded({
  trip,
  given,
  queued,
  queuedMessages,
  noSignal,
}: {
  readonly trip: TripDto;
  /** The same as the site gave it, without the check-ins still on this phone (`queued`). */
  readonly given: TripDto;
  readonly queued: readonly WaitingCheckIn[];
  readonly queuedMessages: readonly WaitingCheckIn[];
  /** What the page says while the site can't be reached, else null. */
  readonly noSignal: string | null;
}): JSX.Element {
  const me = trip.me.user.id;
  const { add, tab: askedTab, save } = route.useSearch();
  const navigate = useNavigate();
  const { isDesktop } = useBreakpoints();
  const lands = useAreaLands(useMemo(() => tripLandIds(trip), [trip]));
  const live = useTripLiveConnection(trip);
  const now = useNow();
  const today = easternTime(now).day;
  const on = onFor(trip, trip.me, now);
  // While the trip is on, the page opens on today.
  const [day, setDay] = useState<string | null>(() => (on ? today : null));
  const { expanded, toggle, dialogProps } = useFullscreenMapDialog();
  // The URL opens a tab, then and later (a tapped notification, the browser's Back). A tap on a tab stays off it: going to
  // another address asks the site who is signed in, which can take minutes on a weak signal.
  const [tab, setTab] = useState<string | null>(askedTab ?? 'plan');
  const [urlTab, setUrlTab] = useState(askedTab);
  if (urlTab !== askedTab) {
    setUrlTab(askedTab);
    if (askedTab !== undefined) setTab(askedTab);
  }
  const [saving, setSaving] = useState(save === 'photos');
  useOpenedByNotice(({ pathname, searchParams }) => {
    if (pathname !== `/trips/${String(trip.id)}`) return;
    const asked = searchParams.get('tab');
    if (asked === 'plan' || asked === 'messages' || asked === 'people') setTab(asked);
    if (searchParams.get('save') === 'photos') setSaving(true);
  });
  const [adding, setAdding] = useState<Adding | null>(null);
  const [opened, setOpened] = useState<TripPlanDto | null>(null);
  const [sheet, setSheet] = useState<Sheet>(null);
  /** "I've heard from Sam": the sheet is about them. */
  const [heardFrom, setHeardFrom] = useState<TripPersonDto | null>(null);
  const plan = usePlanSheet();
  const marks = useMarkLookup();
  const queryClient = useQueryClient();
  const change = useTripChange(trip.id);
  const maker = trip.me.role === 'maker';
  const canEdit = maker || trip.me.role === 'editor';

  // A day no longer on the page (dates changed) falls back to all of them.
  const shownDay = day !== null && pageDays(trip).includes(day) ? day : null;

  // New trip's "Somewhere else", or a place of their own chosen on the invite: open "Add a pin" once, then take it out
  // of the URL.
  const asked = useRef(false);
  useEffect(() => {
    if (asked.current || add === undefined) return;
    asked.current = true;
    setAdding({ step: 'place', initial: null, plan: null, ...(add === 'stay' ? { start: OWN_PLACE } : {}) });
    void navigate({ to: '/trips/$tripId', params: { tripId: String(trip.id) }, search: {}, replace: true });
  }, [add, navigate, trip.id]);

  const sun = useMemo(() => {
    if (shownDay === null) return null;
    const pin = trip.plans.find((p) => p.spot && planOn(trip, p, shownDay))?.spot;
    const land = lands.find((l) => l.point)?.point;
    const at = pin ?? land;
    return at ? sunLabel(shownDay, at.lat, at.lon) : null;
  }, [shownDay, trip, lands]);

  const going = trip.people.filter((p) => p.status === 'going');
  const waiting = trip.people.filter((p) => p.status === 'invited');
  /** On already, or it starts tomorrow. */
  const startsSoon = on || ownDates(trip, trip.me).from === startsBy(now);

  const openPin = (p: TripPlanDto): void => {
    setOpened(p);
  };
  const actions = {
    onPin: openPin,
    onHuntDays: (p: TripPlanDto) => {
      if (!p.hunt) return;
      const mark = marks.markOf(p.hunt.id);
      plan.open({
        hunt: huntOfMark({ ...p.hunt, hunt_id: p.hunt.id }, p.hunt.season_start_year),
        mark: mark ?? null,
      });
    },
    onRemoveHunt: (p: TripPlanDto) => {
      void change(() =>
        unwrap(
          api.trips[':tripId'].items[':itemId'].$delete({
            param: { tripId: String(trip.id), itemId: String(p.id) },
            json: { rev: p.rev },
          }),
        ),
      );
    },
    onHuntAnswer: (p: TripPlanDto, on: boolean) => {
      void change(
        () =>
          unwrap(
            api.trips[':tripId'].items[':itemId'].me.$put({
              param: { tripId: String(trip.id), itemId: String(p.id) },
              json: { on },
            }),
          ),
        { marks: true },
      );
    },
    onNoStay: () => {
      void change(() =>
        unwrap(
          api.trips[':tripId'].me.$put({
            param: { tripId: String(trip.id) },
            json: { status: 'going', stay: 'none' },
          }),
        ),
      );
    },
    onStay: (stop: Stop) => {
      const mine = ownDates(trip, trip.me);
      // Everyone's place, unless this user can't add those, has a place of their own, or is there outside the trip.
      const shared = canEdit && trip.me.stay !== 'own' && stop.days.every((d) => d >= trip.from && d < trip.to);
      // Everyone's place is for all of the stop's nights, whoever pins it; one's own only for one's own.
      const nights = shared ? stop.days : stop.days.filter((d) => d >= mine.from && d < mine.to);
      const first = nights[0];
      const last = nights.at(-1);
      setAdding({
        step: 'place',
        initial: null,
        plan: null,
        start: {
          kind: 'tent',
          audience: shared ? 'everyone' : 'one',
          days: first && last ? [{ from: first, to: last }] : null,
        },
      });
    },
    onAddStop: (stop: Stop) => {
      setAdding({
        step: 'place',
        initial: null,
        plan: null,
        start: { kind: 'hike', days: [{ from: stop.from, to: stop.to }] },
      });
    },
  };

  const checkIn = (): void => {
    setSheet('check-in');
  };
  /** The plan and the people change only on the site: without signal the tap says so. */
  const needsSignal =
    <A extends unknown[]>(run: (...args: A) => void) =>
    (...args: A): void => {
      if (noSignal === null) run(...args);
      else sayNeedsSignal();
    };
  const later = noSignal === null ? '' : ' (needs signal)';

  const header = (
    <Stack gap="xs">
      <Group justify="space-between" wrap="nowrap" align="flex-start">
        <Stack gap={2} style={{ minWidth: 0 }}>
          <Title order={2} size="h3" style={{ overflowWrap: 'anywhere' }}>
            {trip.name}
          </Title>
          <Text size="sm">{tripDatesLabel(trip, true)}</Text>
          <Group gap="xs">
            <Faces people={going.map((p) => p.user)} size={26} />
            <Text size="sm">
              {namesOf(
                going.map((p) => p.user.id),
                trip.people,
                me,
              )}
            </Text>
          </Group>
          {waiting.length > 0 && (
            <Text size="sm" c="dimmed">
              {waitingLabel(waiting.map((p) => p.user))}
            </Text>
          )}
        </Stack>
      </Group>
      <Group gap="xs">
        {on && isDesktop && (
          <Button leftSection={<IconCircleCheck size={18} />} onClick={checkIn}>
            Check in
          </Button>
        )}
        <Button
          variant={on ? 'default' : 'filled'}
          leftSection={<IconMapPinPlus size={18} />}
          disabled={noSignal !== null}
          onClick={() => {
            setAdding({ step: 'place', initial: null, plan: null });
          }}
        >
          Add a pin{later}
        </Button>
        {trip.ended_at === null && (
          <Button
            variant="default"
            leftSection={<IconShare size={18} />}
            disabled={noSignal !== null}
            onClick={() => {
              setSheet('follow');
            }}
          >
            Share{later}
          </Button>
        )}
        <Menu position="bottom-end" withinPortal>
          <Menu.Target>
            <ActionIcon variant="default" size={36} aria-label="More for this trip">
              <IconDots size={18} />
            </ActionIcon>
          </Menu.Target>
          <Menu.Dropdown>
            {!on && (
              <Menu.Item leftSection={<IconCircleCheck size={16} />} onClick={checkIn}>
                Check in
              </Menu.Item>
            )}
            <Menu.Item
              leftSection={<IconPlus size={16} />}
              disabled={noSignal !== null}
              onClick={() => {
                setSheet('add');
              }}
            >
              {canEdit ? 'Add hunts or free days' : 'Add my own hunts'}
              {later}
            </Menu.Item>
            {canEdit && (
              <Menu.Item
                leftSection={<IconPencil size={16} />}
                disabled={noSignal !== null}
                onClick={() => {
                  setSheet('info');
                }}
              >
                Change name or dates{later}
              </Menu.Item>
            )}
            <Menu.Item
              leftSection={<IconCalendarPlus size={16} />}
              onClick={() => {
                downloadTripCalendar(trip);
              }}
            >
              Add to my phone’s calendar
            </Menu.Item>
            <Menu.Divider />
            {going.length > 1 && (
              <Menu.Item
                color="red"
                leftSection={<IconDoorExit size={16} />}
                disabled={noSignal !== null}
                onClick={() => {
                  setSheet('leave');
                }}
              >
                Leave this trip{later}
              </Menu.Item>
            )}
            {maker && (
              <>
                <Menu.Item
                  color="red"
                  leftSection={<IconTrash size={16} />}
                  disabled={noSignal !== null}
                  onClick={() => {
                    setSheet('delete');
                  }}
                >
                  Delete trip{later}
                </Menu.Item>
              </>
            )}
          </Menu.Dropdown>
        </Menu>
      </Group>
    </Stack>
  );

  const waitingPanel = queued.length > 0 && <WaitingPanel trip={given} waiting={queued} now={now} />;
  const saidHome = phoneSaidHome(trip, now);
  const planBody = (
    <>
      {waitingPanel}
      {trip.question && (
        <QuestionPanel
          key={`${trip.question.at} ${String(trip.question.step)}`}
          trip={trip}
          question={trip.question}
          now={now}
        />
      )}
      {saidHome && <PhoneSaidHome trip={trip} said={saidHome} now={now} noSignal={noSignal !== null} />}
      {going
        .filter((p) => statusFor(trip, p.user.id)?.late?.search)
        .map((p) => (
          <MissingPanel
            key={p.user.id}
            trip={trip}
            person={p}
            now={now}
            onHeard={() => {
              setHeardFrom(p);
            }}
          />
        ))}
      {showsRightNow(trip, now) && (
        <RightNow
          trip={trip}
          me={me}
          now={now}
          waiting={trip !== given}
          hideHome={saidHome !== null}
          onCheckIn={checkIn}
          onHome={() => {
            setSheet('home');
          }}
          onHeard={setHeardFrom}
        />
      )}
      {noSignal === null && trip.ended_at === null && (going.length > 1 || startsSoon) && (
        <NotifyCard tripId={trip.id}>
          {going.length > 1
            ? 'When someone on this trip checks in or is overdue.'
            : 'When you’re due back and haven’t checked in.'}
        </NotifyCard>
      )}
      <DayRow trip={trip} day={shownDay} today={today} onDay={setDay} />
      <TripPlan
        trip={trip}
        me={me}
        day={shownDay}
        today={today}
        sun={sun}
        actions={{
          onPin: actions.onPin,
          onHuntDays: needsSignal(actions.onHuntDays),
          onRemoveHunt: needsSignal(actions.onRemoveHunt),
          onHuntAnswer: needsSignal(actions.onHuntAnswer),
          onNoStay: needsSignal(actions.onNoStay),
          onStay: needsSignal(actions.onStay),
          onAddStop: needsSignal(actions.onAddStop),
        }}
      />
    </>
  );
  const messagesBody = (
    <Stack gap="md" flex={1}>
      {waitingPanel}
      <Suspense
        fallback={
          <Center p="md">
            <Loader role="status" aria-label="Loading messages" />
          </Center>
        }
      >
        <MessagesTab
          trip={trip}
          waiting={queuedMessages}
          noSignal={noSignal !== null}
          live={live}
          onOpenPlan={() => {
            setTab('plan');
          }}
          savePhotos={saving}
          onPhotosSaved={() => {
            setSaving(false);
            if (save === undefined) return;
            // Done: a page opened again from this address doesn't ask once more.
            const search = askedTab ? { tab: askedTab } : {};
            void navigate({ to: '/trips/$tripId', params: { tripId: String(trip.id) }, search, replace: true });
          }}
        />
      </Suspense>
    </Stack>
  );
  const peopleBody = (
    <PeopleTab
      trip={trip}
      me={me}
      onlineIds={live.onlineIds}
      onYourDates={needsSignal(() => {
        setSheet('dates');
      })}
      onInvite={needsSignal(() => {
        setSheet('invite');
      })}
      onOverdueInfo={needsSignal(() => {
        setSheet('overdue-info');
      })}
      onFollow={needsSignal(() => {
        setSheet('follow');
      })}
    />
  );
  const tabs = (
    <>
      <Tabs.Tab value="plan" mih={44}>
        Plan
      </Tabs.Tab>
      <Tabs.Tab value="messages" mih={44}>
        <Group gap={6} wrap="nowrap">
          <span>Messages</span>
          {trip.unread > 0 && (
            <Badge size="xs" circle color="red" aria-label={`${String(trip.unread)} unread`}>
              {trip.unread}
            </Badge>
          )}
        </Group>
      </Tabs.Tab>
      <Tabs.Tab value="people" mih={44}>
        People
      </Tabs.Tab>
    </>
  );
  const pad = { p: { base: 'sm', sm: 'md' }, className: layout.safeBottom } as const;

  const map = (
    <Suspense
      fallback={
        <Center h="100%">
          <Loader role="status" aria-label="Loading map" />
        </Center>
      }
    >
      <TripMap
        trip={trip}
        lands={lands}
        me={me}
        day={shownDay}
        now={showsRightNow(trip, now) && (shownDay === null || shownDay === today) ? now : null}
        onPin={openPin}
        expanded={expanded}
        onToggleExpand={toggle}
      />
    </Suspense>
  );
  const expandedProps = dialogProps(`${trip.name} map`);

  return (
    <>
      <BackShell
        title={trip.name}
        back="trips"
        share={false}
        noSignal={noSignal}
        fillViewport={isDesktop}
        body={
          isDesktop ? (
            <Box className={classes.split}>
              <Box className={expanded ? classes.expandedMap : classes.splitMap} {...expandedProps}>
                {map}
              </Box>
              <ScrollArea className={classes.splitContent} type="auto">
                <Stack gap="md" {...pad}>
                  {header}
                  <Tabs value={tab} onChange={setTab} keepMounted={false}>
                    <Tabs.List mb="md">{tabs}</Tabs.List>
                    <Tabs.Panel value="plan">
                      <Stack gap="md">{planBody}</Stack>
                    </Tabs.Panel>
                    <Tabs.Panel value="messages">{messagesBody}</Tabs.Panel>
                    <Tabs.Panel value="people">{peopleBody}</Tabs.Panel>
                  </Tabs>
                </Stack>
              </ScrollArea>
            </Box>
          ) : (
            <Tabs
              value={tab}
              onChange={setTab}
              keepMounted={false}
              {...((on || tab === 'messages') && { className: classes.fillScreen })}
            >
              <Tabs.List grow>{tabs}</Tabs.List>
              <Tabs.Panel value="plan">
                <Box className={expanded ? classes.expandedMap : classes.stackedMap} {...expandedProps}>
                  {map}
                </Box>
                <Stack gap="md" {...pad}>
                  {header}
                  {planBody}
                </Stack>
              </Tabs.Panel>
              <Tabs.Panel value="messages" className={classes.fillRest}>
                <Box {...pad} className={`${layout.safeBottom ?? ''} ${classes.fillRest ?? ''}`}>
                  {messagesBody}
                </Box>
              </Tabs.Panel>
              <Tabs.Panel value="people">
                <Box {...pad}>{peopleBody}</Box>
              </Tabs.Panel>
              {on && tab !== 'messages' && (
                <Box className={classes.bottomBar}>
                  <Button fullWidth size="md" leftSection={<IconCircleCheck size={20} />} onClick={checkIn}>
                    Check in
                  </Button>
                </Box>
              )}
            </Tabs>
          )
        }
      />
      {adding?.step === 'place' && (
        <Suspense fallback={<Skeleton h="100dvh" pos="fixed" inset={0} style={{ zIndex: 260 }} />}>
          <PinPlacer
            trip={trip}
            lands={lands}
            initial={adding.initial}
            onCancel={() => {
              setAdding(null);
            }}
            onPlace={(spot) => {
              setAdding({ step: 'sheet', spot, plan: adding.plan, ...(adding.start ? { start: adding.start } : {}) });
            }}
          />
        </Suspense>
      )}
      {adding?.step === 'sheet' && (
        <PinSheet
          trip={trip}
          me={me}
          spot={adding.spot}
          area={areaAt(lands, adding.spot.lon, adding.spot.lat)}
          plan={adding.plan}
          {...(adding.start ? { start: adding.start } : {})}
          vehicle={on}
          onChangePlace={() => {
            setAdding({
              step: 'place',
              initial: adding.spot,
              plan: adding.plan,
              ...(adding.start ? { start: adding.start } : {}),
            });
          }}
          onClose={() => {
            setAdding(null);
          }}
        />
      )}
      {opened && (
        <PinCard
          trip={trip}
          me={me}
          // The card shows the pin as the trip has it now (a change from the card updates it).
          plan={trip.plans.find((p) => p.id === opened.id) ?? opened}
          onClose={() => {
            setOpened(null);
          }}
          onChange={needsSignal(() => {
            const current = trip.plans.find((p) => p.id === opened.id) ?? opened;
            setOpened(null);
            if (!current.spot) return;
            setAdding({
              step: 'sheet',
              plan: current,
              spot: {
                lat: current.spot.lat,
                lon: current.spot.lon,
                radius_m: current.spot.radius_m as PlacedSpot['radius_m'],
              },
            });
          })}
        />
      )}
      <PlanSheet
        request={plan.request}
        trips={false}
        onClose={() => {
          plan.close();
          // The days changed there are this user's mark: the trip shows them.
          void queryClient.invalidateQueries({ queryKey: [...TRIP_KEY, trip.id] });
        }}
      />
      {(sheet === 'check-in' || sheet === 'home') && (
        <CheckInSheet
          trip={trip}
          {...(sheet === 'home' ? { step: 'home' as const } : {})}
          onClose={() => {
            setSheet(null);
          }}
        />
      )}
      {sheet === 'info' && (
        <TripInfoSheet
          trip={trip}
          onClose={() => {
            setSheet(null);
          }}
        />
      )}
      {sheet === 'add' && (
        <AddToTripSheet
          trip={trip}
          onClose={() => {
            setSheet(null);
          }}
        />
      )}
      {sheet === 'dates' && (
        <YourDatesSheet
          trip={trip}
          onClose={() => {
            setSheet(null);
          }}
          onOwnPlace={() => {
            setAdding({ step: 'place', initial: null, plan: null, start: OWN_PLACE });
          }}
        />
      )}
      {sheet === 'invite' && (
        <InviteFriendsSheet
          trip={trip}
          onClose={() => {
            setSheet(null);
          }}
        />
      )}
      {sheet === 'follow' && (
        <FollowersSheet
          trip={trip}
          onClose={() => {
            setSheet(null);
          }}
        />
      )}
      {sheet === 'overdue-info' && (
        <OverdueInfoSheet
          trip={trip}
          onClose={() => {
            setSheet(null);
          }}
        />
      )}
      {heardFrom && (
        <TripHeardSheet
          trip={trip}
          person={heardFrom}
          onClose={() => {
            setHeardFrom(null);
          }}
        />
      )}
      {sheet === 'leave' && (
        <LeaveTripModal
          trip={trip}
          onHome={() => {
            setSheet('home');
          }}
          onClose={() => {
            setSheet(null);
          }}
        />
      )}
      {sheet === 'delete' && (
        <DeleteTripModal
          trip={trip}
          onClose={() => {
            setSheet(null);
          }}
        />
      )}
    </>
  );
}

/** A trip this user isn't on: one they were removed from, or no such trip. */
function TripMissing({
  removed,
  was = false,
}: {
  readonly removed: boolean;
  /** It was on the screen a moment ago. */
  readonly was?: boolean;
}): JSX.Element {
  useDocumentTitle(removed ? 'Not on this trip' : 'Trip not found');
  return (
    <BackShell
      title="Trip"
      back="trips"
      share={false}
      body={
        <EmptyState
          title={
            was ? 'You’re no longer on this trip' : removed ? 'You’re not on this trip' : 'We can’t find this trip'
          }
          action={<AnchorLink to="/trips">Your trips</AnchorLink>}
        >
          {removed
            ? 'It was deleted, you left it, or you’re no longer on it.'
            : 'The link may be wrong, or the trip was deleted.'}
        </EmptyState>
      }
    />
  );
}
