import {
  ActionIcon,
  Box,
  Button,
  Center,
  Group,
  Loader,
  Menu,
  ScrollArea,
  Skeleton,
  Stack,
  Text,
  Title,
} from '@mantine/core';
import { IconCalendarPlus, IconDots, IconMapPinPlus, IconPencil, IconPlus, IconTrash } from '@tabler/icons-react';
import { getRouteApi, useNavigate } from '@tanstack/react-router';
import { lazy, Suspense, useEffect, useMemo, useRef, useState, type JSX } from 'react';
import { ApiError, api, unwrap } from '../../api/client';
import { useAreaLands } from '../../api/queries';
import { useMe } from '../../auth/session';
import { AnchorLink } from '../../components/AnchorLink';
import { PlanSheet } from '../../components/calendar/PlanSheet';
import { usePlanSheet } from '../../components/calendar/usePlanSheet';
import { EmptyState } from '../../components/EmptyState';
import { BackShell } from '../../components/layout/BackShell';
import layout from '../../components/layout/layout.module.css';
import { useBreakpoints } from '../../components/layout/useBreakpoints';
import { QueryErrorAlert } from '../../components/QueryErrorAlert';
import { Faces } from '../../components/trips/Faces';
import { PinCard } from '../../components/trips/PinCard';
import type { PlacedSpot } from '../../components/trips/PinPlacer';
import { PinSheet, type PinStart } from '../../components/trips/PinSheet';
import { DayRow, TripPlan } from '../../components/trips/TripPlan';
import { AddToTripSheet, DeleteTripModal, TripInfoSheet } from '../../components/trips/TripSheets';
import { useDocumentTitle } from '../../hooks/useDocumentTitle';
import { huntOfMark } from '../../marks/marks';
import { useMarkLookup } from '../../marks/useMarks';
import { areaAt } from '../../trips/geo';
import { downloadTripCalendar } from '../../trips/ics';
import {
  namesOf,
  planOn,
  tripDatesLabel,
  tripLandIds,
  type Stop,
  type TripDto,
  type TripPlanDto,
} from '../../trips/plan';
import { sunLabel } from '../../trips/sun';
import { useTrip, useTripChange } from '../../trips/useTrips';
import classes from '../AreaPage.module.css';

const TripMap = lazy(() => import('../../components/trips/TripMap'));
const PinPlacer = lazy(() => import('../../components/trips/PinPlacer'));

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

type Sheet = 'info' | 'add' | 'delete' | null;

/** One trip: its map and plan, day by day (`/trips/$tripId`). */
export function TripPage(): JSX.Element {
  const { tripId } = route.useParams();
  const id = Number(tripId);
  return Number.isInteger(id) && id > 0 ? <TripView key={id} id={id} /> : <TripMissing removed={false} />;
}

function TripView({ id }: { readonly id: number }): JSX.Element {
  const trip = useTrip(id);
  const me = useMe().data?.user?.id ?? '';
  useDocumentTitle(trip.data?.name ?? 'Trip');
  if (trip.error instanceof ApiError && trip.error.status === 404) return <TripMissing removed />;
  if (trip.error) {
    return (
      <BackShell
        title="Trip"
        back="/trips"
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
        back="/trips"
        share={false}
        body={
          <Center p="xl">
            <Loader role="status" aria-label="Loading the trip" />
          </Center>
        }
      />
    );
  }
  return <TripLoaded trip={trip.data} me={me} />;
}

function TripLoaded({ trip, me }: { readonly trip: TripDto; readonly me: string }): JSX.Element {
  const { add } = route.useSearch();
  const navigate = useNavigate();
  const { isDesktop } = useBreakpoints();
  const lands = useAreaLands(useMemo(() => tripLandIds(trip), [trip]));
  const [day, setDay] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [adding, setAdding] = useState<Adding | null>(null);
  const [opened, setOpened] = useState<TripPlanDto | null>(null);
  const [sheet, setSheet] = useState<Sheet>(null);
  const plan = usePlanSheet();
  const marks = useMarkLookup();
  const change = useTripChange(trip.id);
  const maker = trip.me.role === 'maker';
  const canEdit = maker || trip.me.role === 'editor';

  // A day outside the trip (its dates changed) falls back to all of them.
  const shownDay = day !== null && day >= trip.from && day <= trip.to ? day : null;

  // New trip's "Somewhere else": open "Add a pin" once, then take it out of the URL.
  const asked = useRef(false);
  useEffect(() => {
    if (asked.current || add !== 'pin') return;
    asked.current = true;
    setAdding({ step: 'place', initial: null, plan: null });
    void navigate({ to: '/trips/$tripId', params: { tripId: String(trip.id) }, search: {}, replace: true });
  }, [add, navigate, trip.id]);

  useEffect(() => {
    if (!expanded) return;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setExpanded(false);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [expanded]);

  const sun = useMemo(() => {
    if (shownDay === null) return null;
    const pin = trip.plans.find((p) => p.spot && planOn(trip, p, shownDay))?.spot;
    const land = lands.find((l) => l.point)?.point;
    const at = pin ?? land;
    return at ? sunLabel(shownDay, at.lat, at.lon) : null;
  }, [shownDay, trip, lands]);

  const going = trip.people.filter((p) => p.status === 'going');
  const waiting = trip.people.filter((p) => p.status === 'invited');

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
    onStay: (stop: Stop) => {
      const nights = stop.days.filter((d) => d !== trip.to);
      const first = nights[0];
      const last = nights.at(-1);
      setAdding({
        step: 'place',
        initial: null,
        plan: null,
        start: { kind: 'tent', days: first && last ? [{ from: first, to: last }] : null },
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
              {namesOf(
                waiting.map((p) => p.user.id),
                trip.people,
                me,
              )}{' '}
              {waiting.length === 1 ? 'hasn’t' : 'haven’t'} answered
            </Text>
          )}
        </Stack>
      </Group>
      <Group gap="xs">
        <Button
          leftSection={<IconMapPinPlus size={18} />}
          onClick={() => {
            setAdding({ step: 'place', initial: null, plan: null });
          }}
        >
          Add a pin
        </Button>
        <Menu position="bottom-end" withinPortal>
          <Menu.Target>
            <ActionIcon variant="default" size={36} aria-label="More for this trip">
              <IconDots size={18} />
            </ActionIcon>
          </Menu.Target>
          <Menu.Dropdown>
            {canEdit && (
              <Menu.Item
                leftSection={<IconPlus size={16} />}
                onClick={() => {
                  setSheet('add');
                }}
              >
                Add hunts or free days
              </Menu.Item>
            )}
            {canEdit && (
              <Menu.Item
                leftSection={<IconPencil size={16} />}
                onClick={() => {
                  setSheet('info');
                }}
              >
                Change name or dates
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
            {maker && (
              <>
                <Menu.Divider />
                <Menu.Item
                  color="red"
                  leftSection={<IconTrash size={16} />}
                  onClick={() => {
                    setSheet('delete');
                  }}
                >
                  Delete trip
                </Menu.Item>
              </>
            )}
          </Menu.Dropdown>
        </Menu>
      </Group>
    </Stack>
  );

  const content = (
    <Stack gap="md" p={{ base: 'sm', sm: 'md' }} className={layout.safeBottom}>
      {header}
      <DayRow trip={trip} day={shownDay} onDay={setDay} />
      <TripPlan trip={trip} me={me} day={shownDay} sun={sun} actions={actions} />
    </Stack>
  );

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
        onPin={openPin}
        expanded={expanded}
        onToggleExpand={() => {
          setExpanded((v) => !v);
        }}
      />
    </Suspense>
  );
  const expandedProps = expanded ? { role: 'dialog', 'aria-modal': true, 'aria-label': `${trip.name} map` } : {};

  return (
    <>
      <BackShell
        title={trip.name}
        back="/trips"
        share={false}
        fillViewport={isDesktop}
        body={
          isDesktop ? (
            <Box className={classes.split}>
              <Box className={expanded ? classes.expandedMap : classes.splitMap} {...expandedProps}>
                {map}
              </Box>
              <ScrollArea className={classes.splitContent} type="auto">
                {content}
              </ScrollArea>
            </Box>
          ) : (
            <>
              <Box className={expanded ? classes.expandedMap : classes.stackedMap} {...expandedProps}>
                {map}
              </Box>
              {content}
            </>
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
          onChange={() => {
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
          }}
        />
      )}
      <PlanSheet request={plan.request} onClose={plan.close} />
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
function TripMissing({ removed }: { readonly removed: boolean }): JSX.Element {
  useDocumentTitle(removed ? 'Not on this trip' : 'Trip not found');
  return (
    <BackShell
      title="Trip"
      back="/trips"
      share={false}
      body={
        <EmptyState
          title={removed ? 'You’re not on this trip' : 'We can’t find this trip'}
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
