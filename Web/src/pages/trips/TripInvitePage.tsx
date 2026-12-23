import { Alert, Box, Button, Center, Checkbox, Container, Group, Loader, Stack, Text, Title } from '@mantine/core';
import { useNavigate } from '@tanstack/react-router';
import { lazy, Suspense, useMemo, useState, type JSX } from 'react';
import { api, unwrap } from '../../api/client';
import { useAreaLands } from '../../api/queries';
import { PageShell } from '../../components/layout/PageShell';
import { Section } from '../../components/Section';
import { Faces } from '../../components/trips/Faces';
import { PinCard } from '../../components/trips/PinCard';
import { YourPart } from '../../components/trips/YourPart';
import { UserAvatar } from '../../components/UserAvatar';
import { useFriends } from '../../friends/useFriends';
import { huntTitle } from '../../search/format';
import { todayIso } from '../../search/when';
import {
  forEveryone,
  huntChoiceLabel,
  huntInDates,
  listNames,
  myPart,
  namesOf,
  partBody,
  tripDatesLabel,
  tripLandIds,
  type MyPart,
  type TripDto,
  type TripPlanDto,
} from '../../trips/core/plan';
import { useExpandedMap } from '../../trips/useExpandedMap';
import { useTouch } from '../../trips/useTouch';
import { useTripChange } from '../../trips/useTrips';
import classes from '../AreaPage.module.css';

const TripMap = lazy(() => import('../../components/trips/TripMap'));

/**
 * Where someone answers an invite (the same address as the trip): what it is and who asked, the map, their own part
 * of it (dates, where they stay, which hunts), and who will see what. Joining marks the ticked hunts Going.
 */
export function TripInvitePage({ trip, me }: { readonly trip: TripDto; readonly me: string }): JSX.Element {
  const navigate = useNavigate();
  const change = useTripChange(trip.id);
  const { touch } = useTouch();
  const lands = useAreaLands(useMemo(() => tripLandIds(trip), [trip]));
  const { expanded, toggle } = useExpandedMap();
  const [opened, setOpened] = useState<TripPlanDto | null>(null);
  const [part, setPart] = useState<MyPart>(() => myPart(trip));
  const [unticked, setUnticked] = useState<ReadonlySet<number>>(new Set());
  const [busy, setBusy] = useState<'join' | 'decline' | null>(null);
  const friends = useFriends().data?.friends;

  const hunts = trip.plans.filter((p) => p.hunt !== null && forEveryone(p));
  const going = trip.people.filter((p) => p.status === 'going');
  const strangers = friends
    ? going.filter((p) => p.user.id !== me && !friends.some((f) => f.user.id === p.user.id))
    : [];
  const over = trip.to < todayIso();

  const join = async (): Promise<void> => {
    setBusy('join');
    const body = partBody(trip, part);
    const joined = await change(
      () =>
        unwrap(
          api.trips[':tripId'].me.$put({
            param: { tripId: String(trip.id) },
            json: {
              status: 'going',
              ...body,
              hunts: hunts.filter((p) => !unticked.has(p.id) && huntInDates(p, me, part)).map((p) => p.id),
            },
          }),
        ),
      { marks: true, me: true },
    );
    setBusy(null);
    // The trip's own page now stands at this address; a place of their own is pinned next.
    if (joined && body.stay === 'own') {
      await navigate({
        to: '/trips/$tripId',
        params: { tripId: String(trip.id) },
        search: { add: 'stay' },
        replace: true,
      });
    }
  };
  const decline = async (): Promise<void> => {
    setBusy('decline');
    const done = await change(
      () => unwrap(api.trips[':tripId'].me.$put({ param: { tripId: String(trip.id) }, json: { status: 'declined' } })),
      { me: true },
    );
    setBusy(null);
    if (done !== undefined) await navigate({ to: '/trips' });
  };

  const asker = trip.me.invited_by;
  const expandedProps = expanded ? { role: 'dialog', 'aria-modal': true, 'aria-label': `${trip.name} map` } : {};
  return (
    <PageShell>
      <Container size="sm" px={0}>
        <Stack gap="lg" pb="xl">
          <Group gap="sm" wrap="nowrap" align="flex-start">
            {asker && <UserAvatar name={asker.name} image={asker.image} size={44} aria-hidden />}
            <Stack gap={2} style={{ minWidth: 0 }}>
              <Text size="sm">{asker ? `${asker.name} invited you` : 'You’re invited'}</Text>
              <Title order={1} size="h2" style={{ overflowWrap: 'anywhere' }}>
                {trip.name}
              </Title>
              <Text size="sm" c="dimmed">
                {tripDatesLabel(trip, true)}
              </Text>
            </Stack>
          </Group>
          {trip.me.note && <Text style={{ overflowWrap: 'anywhere' }}>“{trip.me.note}”</Text>}
          <Box
            className={expanded ? classes.expandedMap : undefined}
            {...(expanded ? {} : { h: 220 })}
            {...expandedProps}
          >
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
                day={null}
                onPin={setOpened}
                expanded={expanded}
                onToggleExpand={toggle}
              />
            </Suspense>
          </Box>
          {over && (
            <Alert color="gray" variant="light">
              This trip is over.
            </Alert>
          )}
          <Section title="Your part of it">
            <YourPart trip={trip} value={part} onChange={setPart} datesLabel="When are you coming?" />
          </Section>
          {hunts.length > 0 && (
            <Section
              title="Which hunts are you in for?"
              description="The ones you tick are marked Going on your own calendar."
            >
              {hunts.map((plan) => {
                const within = huntInDates(plan, me, part);
                return (
                  <Checkbox
                    key={plan.id}
                    checked={within && !unticked.has(plan.id)}
                    disabled={!within}
                    onChange={(e) => {
                      const next = new Set(unticked);
                      if (e.currentTarget.checked) next.delete(plan.id);
                      else next.add(plan.id);
                      setUnticked(next);
                    }}
                    label={plan.hunt ? `${plan.hunt.location_name} · ${huntTitle(plan.hunt)}` : ''}
                    styles={{ label: { fontWeight: 600 } }}
                    description={huntChoiceLabel(trip, plan, me, part)}
                  />
                );
              })}
            </Section>
          )}
          <Section title="Who’s going">
            <Group gap="xs">
              <Faces people={going.map((p) => p.user)} size={32} />
              <Text size="sm">{listNames(going.map((p) => p.user.name))}</Text>
            </Group>
            <Text size="sm" c="dimmed">
              Once you’re in, everyone here sees your name, your dates, and the pins you add unless you hide them. You
              see theirs.
              {strangers.length > 0 &&
                ` You and ${namesOf(
                  strangers.map((p) => p.user.id),
                  trip.people,
                  me,
                )} aren’t friends on this site, so you’ll see each other only in this trip.`}
            </Text>
          </Section>
          <Group justify="flex-end" gap="xs">
            <Button
              variant="default"
              style={touch}
              loading={busy === 'decline'}
              disabled={busy === 'join'}
              onClick={() => void decline()}
            >
              Decline
            </Button>
            <Button style={touch} loading={busy === 'join'} disabled={busy === 'decline'} onClick={() => void join()}>
              Join the trip
            </Button>
          </Group>
        </Stack>
      </Container>
      {opened && (
        <PinCard
          trip={trip}
          me={me}
          plan={opened}
          onChange={() => undefined}
          onClose={() => {
            setOpened(null);
          }}
        />
      )}
    </PageShell>
  );
}
