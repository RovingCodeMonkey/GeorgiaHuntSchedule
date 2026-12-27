import type { FollowDto, NearbyAskCreateResponse, NearbyAskPreviewDto, TripPlanDto } from '@ga-hunts/api/rpc';
import { firstName, isBack, phoneWords, tripClock } from '@ga-hunts/api/trip-events';
import {
  Alert,
  Anchor,
  Box,
  Button,
  Center,
  Group,
  Loader,
  Paper,
  ScrollArea,
  Stack,
  Text,
  Title,
} from '@mantine/core';
import {
  IconBroadcast,
  IconCloudOff,
  IconDirections,
  IconEye,
  IconMapPin,
  IconPhoneCall,
  IconShieldCheck,
} from '@tabler/icons-react';
import { lazy, Suspense, useId, useMemo, useState, type JSX, type ReactNode } from 'react';
import { areaPageLink } from '../../app/addresses';
import { useAreaLands } from '../../api/queries';
import { directionsUrl } from '../../area/seasons';
import { useFullscreenMapDialog } from '../../hooks/useFullscreenMapDialog';
import pageClasses from '../../pages/AreaPage.module.css';
import { huntTitle } from '../../search/format';
import {
  followAreas,
  followAsTrip,
  followNow,
  followStops,
  privateWords,
  tellWords,
  type FollowNow,
  type Said,
} from '../../trips/core/follow';
import {
  isStay,
  pinName,
  pinWhat,
  stayNights,
  stopLabel,
  tripDatesLabel,
  tripLandIds,
  type Stop,
  type TripDto,
} from '../../trips/core/plan';
import type { Heard } from '../../trips/useCheckIn';
import { useNow } from '../../trips/useNow';
import { useTouch } from '../../trips/useTouch';
import { AnchorLink } from '../AnchorLink';
import layout from '../layout/layout.module.css';
import { useBreakpoints } from '../layout/useBreakpoints';
import { Section } from '../Section';
import { CheckInLines } from './CheckInLines';
import { AskSheet } from './AskSheet';
import classes from './FollowView.module.css';
import lateClasses from './LatePanels.module.css';
import { PinIcon } from './pinIcons';
import planClasses from './TripPlan.module.css';
import { TripSheet } from './TripSheet';

const TripMap = lazy(() => import('./TripMap'));
const HeardSheet = lazy(() => import('./HeardSheet').then((m) => ({ default: m.HeardSheet })));

/**
 * One member's trip as someone following from home sees it, by a private link or as a friend: how they are, what to do when
 * they can't be reached (first, once they are late), the map, where they plan to be, and their check-ins, newest first.
 */
export function FollowView({
  follow,
  asOf,
  ends,
  onHeard,
  onAskPreview,
  onAskSend,
  onAsked,
  named = false,
  above,
  below,
}: {
  readonly follow: FollowDto;
  /** When this was fetched, once looking again failed; null while the page is up to date. */
  readonly asOf: Date | null;
  /** "the link stops working …", for the last lines. */
  readonly ends: string;
  readonly onHeard: (heard: Heard) => Promise<boolean>;
  readonly onAskPreview?: () => Promise<NearbyAskPreviewDto>;
  readonly onAskSend?: () => Promise<NearbyAskCreateResponse>;
  readonly onAsked?: () => void;
  /** Begin with "Sam’s trip" as the page's heading, where the header above doesn't say it. */
  readonly named?: boolean;
  readonly above?: ReactNode;
  readonly below?: ReactNode;
}): JSX.Element {
  const now = useNow();
  const { isDesktop } = useBreakpoints();
  const { expanded, toggle, dialogProps } = useFullscreenMapDialog();
  const [hearing, setHearing] = useState(false);
  const [opened, setOpened] = useState<TripPlanDto | null>(null);
  const trip = useMemo(() => followAsTrip(follow), [follow]);
  const lands = useAreaLands(useMemo(() => tripLandIds(trip), [trip]));
  const first = firstName(follow.person);
  const state = followNow(follow, now);
  const late = state.tone === 'overdue' || state.tone === 'told';
  const home = isBack(follow.status?.state ?? null);
  const kept = privateWords(follow);
  const areas = followAreas(follow);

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
        me=""
        day={null}
        now={home ? null : now}
        onPin={setOpened}
        expanded={expanded}
        onToggleExpand={toggle}
      />
    </Suspense>
  );
  const expandedProps = dialogProps(`${trip.name} map`);
  const steps = follow.contact && (
    <Steps
      follow={follow}
      late={late}
      now={now}
      onHeard={() => {
        setHearing(true);
      }}
      onAskPreview={onAskPreview}
      onAskSend={onAskSend}
      onAsked={onAsked}
    />
  );

  const content = (
    <Stack gap="md" p={{ base: 'sm', sm: 'md' }} className={layout.safeBottom}>
      {above}
      <Stack gap={2}>
        {named && (
          <Title order={1} size="h3" style={{ overflowWrap: 'anywhere' }}>
            {trip.name}
          </Title>
        )}
        <Text size="sm">{tripDatesLabel(trip, true)}</Text>
        {areas && (
          <Text size="sm" c="dimmed">
            {areas}
          </Text>
        )}
      </Stack>
      {asOf && (
        <Alert color="yellow" icon={<IconCloudOff size={18} />} role="status">
          Couldn’t look for news. This is from {tripClock(asOf.toISOString(), now)}.
        </Alert>
      )}
      <StatusCard state={state} ends={ends} />
      {late && steps}
      {!isDesktop && (
        <Box className={expanded ? pageClasses.expandedMap : classes.map} {...expandedProps}>
          {map}
        </Box>
      )}
      <Section title={`Where ${first} plans to be`}>
        <Stack gap="md">
          {followStops(trip).map((stop) => (
            <StopPlans key={stop.from} trip={trip} stop={stop} />
          ))}
          {kept && (
            <Text size="sm" c="dimmed">
              {kept}
            </Text>
          )}
        </Stack>
      </Section>
      <Section title="Check-ins">
        <CheckInLines lines={follow.events} newestFirst none={`${first} hasn’t checked in yet.`} />
      </Section>
      {!late && steps}
      <Text size="xs" c="dimmed">
        Only {first}’s own plan is shown. Others may be along who aren’t listed here. This page updates by itself, and{' '}
        {ends}. Times are Eastern.
      </Text>
      {below}
    </Stack>
  );

  return (
    <>
      {isDesktop ? (
        <Box className={pageClasses.split}>
          <Box className={expanded ? pageClasses.expandedMap : pageClasses.splitMap} {...expandedProps}>
            {map}
          </Box>
          <ScrollArea className={pageClasses.splitContent} type="auto">
            {content}
          </ScrollArea>
        </Box>
      ) : (
        content
      )}
      {opened && (
        <FollowedPin
          trip={trip}
          plan={opened}
          onClose={() => {
            setOpened(null);
          }}
        />
      )}
      {hearing && (
        <Suspense fallback={null}>
          <HeardSheet
            from={{
              name: follow.person,
              toHome: follow.status?.late?.what === 'home',
              by: { follower: follow.you },
            }}
            send={onHeard}
            onClose={() => {
              setHearing(false);
            }}
          />
        </Suspense>
      )}
    </>
  );
}

const TONES: Readonly<Record<FollowNow['tone'], string | undefined>> = {
  plain: undefined,
  home: classes.home,
  overdue: lateClasses.question,
  told: lateClasses.told,
};

function StatusCard({ state, ends }: { readonly state: FollowNow; readonly ends: string }): JSX.Element {
  const title = useId();
  const late = state.last !== null;
  return (
    <Paper
      component="section"
      aria-labelledby={title}
      withBorder
      radius="md"
      p="md"
      {...(TONES[state.tone] && { className: TONES[state.tone] })}
    >
      <Group wrap="nowrap" gap="sm" align="flex-start">
        {state.tone === 'home' && <IconShieldCheck size={22} aria-hidden style={{ flexShrink: 0 }} />}
        <Stack gap={4} style={{ minWidth: 0 }}>
          {/* Read out when they become late or get home while the page is open. */}
          <div role={late ? 'alert' : 'status'}>
            <Title id={title} order={2} size="h4" style={{ overflowWrap: 'anywhere' }}>
              {state.title}
            </Title>
          </div>
          {state.lines.map((line) => (
            <Text key={line} size="sm" style={{ overflowWrap: 'anywhere' }}>
              {line}
            </Text>
          ))}
          {state.last && (
            <div className={lateClasses.clue}>
              <IconMapPin size={20} aria-hidden />
              <Stack gap={0} style={{ minWidth: 0 }}>
                <Text size="sm" fw={600} style={{ overflowWrap: 'anywhere' }}>
                  {state.last.title}
                </Text>
                {state.last.about && (
                  <Text size="sm" style={{ overflowWrap: 'anywhere' }}>
                    {state.last.about}
                  </Text>
                )}
              </Stack>
            </div>
          )}
          {state.tone === 'home' && (
            <Text size="sm">
              {ends.charAt(0).toUpperCase()}
              {ends.slice(1)}.
            </Text>
          )}
        </Stack>
      </Group>
    </Paper>
  );
}

const SaidLine = ({ said }: { readonly said: Said }): JSX.Element => (
  <>
    {said.before}
    <strong>{said.strong}</strong>
    {said.after}
  </>
);

/** Call them, then 911 with the county, and what to tell them. */
function Steps({
  follow,
  late,
  now,
  onHeard,
  onAskPreview,
  onAskSend,
  onAsked,
}: {
  readonly follow: FollowDto;
  readonly late: boolean;
  readonly now: Date;
  readonly onHeard: () => void;
  readonly onAskPreview?: (() => Promise<NearbyAskPreviewDto>) | undefined;
  readonly onAskSend?: (() => Promise<NearbyAskCreateResponse>) | undefined;
  readonly onAsked?: (() => void) | undefined;
}): JSX.Element {
  const { touch } = useTouch();
  const [askOpen, setAskOpen] = useState(false);
  const first = firstName(follow.person);
  const phone = follow.contact?.phone ?? '';
  const words = tellWords(follow, now);
  const search = follow.status?.late?.search ?? null;
  const sightings = search?.sightings ?? [];
  const nearbyAsk = search?.nearby_ask ?? null;
  const canAsk =
    follow.nearby_asks_enabled &&
    search?.can_ask_nearby === true &&
    nearbyAsk === null &&
    onAskPreview !== undefined &&
    onAskSend !== undefined;
  return (
    <Section title={late ? 'What to do' : `If you can’t reach ${first}`}>
      <ol className={classes.steps}>
        <li>
          {phone ? (
            <>
              Call or text {first}:{' '}
              <Anchor href={`tel:${phone}`} inherit fw={600}>
                {phoneWords(phone)}
              </Anchor>
              . A text can get through when a call can’t.
            </>
          ) : (
            `Call or text ${first}. A text can get through when a call can’t. ${first} gave no phone number here.`
          )}
        </li>
        <li>
          Still nothing? Call{' '}
          <Anchor href="tel:911" inherit fw={600}>
            911
          </Anchor>{' '}
          {words.county ? (
            <>
              and say it’s for <strong>{words.county}</strong>.
            </>
          ) : (
            `and tell them where ${first} was going.`
          )}
        </li>
        <li>
          {words.last ? (
            <>
              Tell them <SaidLine said={words.last} />
            </>
          ) : (
            `Tell them where ${first} plans to be: it’s on this page.`
          )}
          {words.vehicle && (
            <>
              {' '}
              <SaidLine said={words.vehicle} />
            </>
          )}
        </li>
      </ol>
      {sightings.length > 0 && (
        <Stack gap="xs">
          {sightings.map((sg) => (
            <Group key={sg.id} gap="xs" wrap="nowrap" align="flex-start">
              <IconEye size={18} aria-hidden style={{ flexShrink: 0, marginTop: 2 }} />
              <Text size="sm" style={{ overflowWrap: 'anywhere' }}>
                <strong>
                  {sg.who || 'Another hunter'} saw {sg.saw === 'person' ? first : 'the vehicle'}
                  {sg.place_words ? ` at ${sg.place_words}` : ''}
                </strong>{' '}
                ({tripClock(sg.at, now)}){sg.note ? ` · ${sg.note}` : ''}
              </Text>
            </Group>
          ))}
        </Stack>
      )}
      {nearbyAsk?.status === 'open' && (
        <Text size="sm" c="dimmed">
          Asked {String(nearbyAsk.recipient_count)} opted-in {nearbyAsk.recipient_count === 1 ? 'hunter' : 'hunters'}{' '}
          nearby · {String(nearbyAsk.answered_count)} answered · {String(nearbyAsk.sighting_count)}{' '}
          {nearbyAsk.sighting_count === 1 ? 'sighting' : 'sightings'}
        </Text>
      )}
      {(phone || follow.can_say_heard || canAsk) && (
        <Group gap="xs">
          {phone && (
            <Button
              component="a"
              href={`tel:${phone}`}
              variant={late ? 'filled' : 'default'}
              leftSection={<IconPhoneCall size={18} aria-hidden />}
              style={touch}
            >
              Call {first}
            </Button>
          )}
          {follow.can_say_heard && (
            <Button variant="default" style={touch} onClick={onHeard}>
              I’ve heard from {first}
            </Button>
          )}
          {canAsk && (
            <Button
              variant="default"
              leftSection={<IconBroadcast size={18} aria-hidden />}
              style={touch}
              onClick={() => {
                setAskOpen(true);
              }}
            >
              Ask other groups
            </Button>
          )}
        </Group>
      )}
      {askOpen && onAskPreview && onAskSend && (
        <AskSheet
          firstName={first}
          loadPreview={onAskPreview}
          sendAsk={onAskSend}
          onSent={() => {
            onAsked?.();
            setAskOpen(false);
          }}
          onClose={() => {
            setAskOpen(false);
          }}
        />
      )}
      <Text size="sm">This site can’t call for help. It only shows what {first} shared.</Text>
    </Section>
  );
}

/** A run of days with the same plans: the hunts with the pins in their area, the other pins, then where they sleep. */
function StopPlans({ trip, stop }: { readonly trip: TripDto; readonly stop: Stop }): JSX.Element {
  const label = stopLabel(stop.from, stop.to);
  const pins = [...stop.pins, ...stop.stays];
  return (
    <Stack component="section" aria-label={label} gap="xs">
      <Title order={3} size="h5">
        {label}
      </Title>
      {stop.hunts.map(({ plan, pins: inside }) => (
        <Stack key={plan.id} gap={4}>
          <HuntRow plan={plan} />
          {inside.map((pin) => (
            <PinRow key={pin.id} trip={trip} plan={pin} indent />
          ))}
        </Stack>
      ))}
      {pins.map((pin) => (
        <PinRow key={pin.id} trip={trip} plan={pin} />
      ))}
      {stop.hunts.length + pins.length === 0 && (
        <Text size="sm" c="dimmed">
          Nothing planned.
        </Text>
      )}
    </Stack>
  );
}

function HuntRow({ plan }: { readonly plan: TripPlanDto }): JSX.Element | null {
  const { hunt } = plan;
  if (!hunt) return null;
  return (
    <Group gap="xs" wrap="nowrap" align="flex-start">
      <span className={planClasses.icon} aria-hidden>
        <PinIcon kind="hunt" size={16} />
      </span>
      <Stack gap={0} style={{ minWidth: 0 }}>
        {hunt.public_land_id !== null ? (
          <AnchorLink {...areaPageLink(hunt.public_land_id, hunt.location_name)} fw={600} size="sm">
            {hunt.location_name}
          </AnchorLink>
        ) : (
          <Text fw={600} size="sm">
            {hunt.location_name}
          </Text>
        )}
        <Text size="sm" c="dimmed">
          {huntTitle(hunt)}
        </Text>
      </Stack>
    </Group>
  );
}

const whatWords = (trip: TripDto, plan: TripPlanDto): string =>
  isStay(plan) ? `${pinWhat(plan)} · ${stayNights(trip, plan)}` : pinWhat(plan);

function PinRow({
  trip,
  plan,
  indent = false,
}: {
  readonly trip: TripDto;
  readonly plan: TripPlanDto;
  readonly indent?: boolean;
}): JSX.Element {
  return (
    <Group justify="space-between" wrap="nowrap" gap="xs" {...(indent && { className: planClasses.indent })}>
      <Group gap="xs" wrap="nowrap" align="flex-start" style={{ minWidth: 0 }}>
        <span className={planClasses.icon} aria-hidden>
          <PinIcon kind={plan.kind} size={16} />
        </span>
        <Stack gap={0} style={{ minWidth: 0 }}>
          <Text size="sm" fw={600} style={{ overflowWrap: 'anywhere' }}>
            {pinName(plan)}
          </Text>
          <Text size="sm" c="dimmed">
            {whatWords(trip, plan)}
          </Text>
        </Stack>
      </Group>
      <Directions plan={plan} />
    </Group>
  );
}

function Directions({ plan }: { readonly plan: TripPlanDto }): JSX.Element | null {
  const { touch } = useTouch();
  if (!plan.spot) return null;
  return (
    <Button
      component="a"
      href={directionsUrl(plan.spot)}
      target="_blank"
      rel="noopener noreferrer"
      variant="default"
      size="xs"
      style={{ flexShrink: 0, ...touch }}
      leftSection={<IconDirections size={16} aria-hidden />}
      aria-label={`Directions to ${pinName(plan)}`}
    >
      Directions
    </Button>
  );
}

/** A pin tapped on the map: what it is, when, and Directions. */
function FollowedPin({
  trip,
  plan,
  onClose,
}: {
  readonly trip: TripDto;
  readonly plan: TripPlanDto;
  readonly onClose: () => void;
}): JSX.Element {
  const land = plan.public_land?.name;
  return (
    <TripSheet title={pinName(plan)} onClose={onClose} size="sm" footer={<Directions plan={plan} />}>
      <Stack gap={2}>
        <Text size="sm">{whatWords(trip, plan)}</Text>
        {(land ?? plan.county) && (
          <Text size="sm" c="dimmed">
            {[land, plan.county ? `${plan.county} County` : null].filter(Boolean).join(', ')}
          </Text>
        )}
      </Stack>
    </TripSheet>
  );
}
