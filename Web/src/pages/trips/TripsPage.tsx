import type { TripFollowingDto, TripSummaryDto } from '@ga-hunts/api/rpc';
import { firstName } from '@ga-hunts/api/trip-events';
import { Container, Group, Loader, Paper, Stack, Text, Title } from '@mantine/core';
import { IconChevronRight, IconMap2, IconPlus } from '@tabler/icons-react';
import type { JSX } from 'react';
import { useMe } from '../../auth/session';
import { ButtonLink } from '../../components/ButtonLink';
import { AnchorLink } from '../../components/AnchorLink';
import { CardLink } from '../../components/CardLink';
import { EmptyState } from '../../components/EmptyState';
import { PageShell } from '../../components/layout/PageShell';
import { QueryErrorAlert } from '../../components/QueryErrorAlert';
import { Section } from '../../components/Section';
import { Faces } from '../../components/trips/Faces';
import { UserAvatar } from '../../components/UserAvatar';
import { useDocumentTitle } from '../../hooks/useDocumentTitle';
import { todayIso } from '../../search/when';
import { tripDatesLabel, waitingLabel, whenLabel } from '../../trips/core/plan';
import { usePhoneUser, useTrips } from '../../trips/useTrips';

/** The user's trips: invites waiting for an answer, on now and coming up, friends' they follow, and past ones; and New trip. */
export function TripsPage(): JSX.Element {
  useDocumentTitle('Trips');
  const trips = useTrips();
  const phone = usePhoneUser();
  const fromPhone = useMe().data === undefined && phone !== null;
  const today = todayIso();
  const data = trips.data;
  const current = data ? [...data.now, ...data.coming] : [];
  const invites = data?.invites ?? [];
  const following = data?.following ?? [];
  const empty = data !== undefined && current.length + invites.length + data.past.length + following.length === 0;

  return (
    <PageShell>
      <Container size="sm" px={0}>
        <Stack gap="lg" pb="xl">
          <Group justify="space-between" wrap="nowrap">
            <Title order={1} size="h2">
              Trips
            </Title>
            {!empty && (
              <ButtonLink to="/trips/new" leftSection={<IconPlus size={18} />}>
                New trip
              </ButtonLink>
            )}
          </Group>
          {trips.isPending ? (
            <Loader role="status" aria-label="Loading your trips" />
          ) : trips.error && !data ? (
            <QueryErrorAlert
              title="Could not load your trips"
              error={trips.error}
              onRetry={() => void trips.refetch()}
            />
          ) : empty ? (
            <Section title="Your trips">
              <EmptyState
                icon={<IconMap2 size={36} aria-hidden />}
                title="No trips yet"
                action={
                  <ButtonLink to="/trips/new" leftSection={<IconPlus size={18} />}>
                    New trip
                  </ButtonLink>
                }
              >
                Put your hunts and free days together, pin where you’re staying, and plan each day.
              </EmptyState>
            </Section>
          ) : (
            <>
              {fromPhone && (
                <Text size="sm">No signal. These are the trips on this phone: those on now, near, or just over.</Text>
              )}
              {invites.length > 0 && (
                <Section title="Trip invites">
                  {invites.map((t) => (
                    <InviteRow key={t.id} trip={t} />
                  ))}
                </Section>
              )}
              {current.length > 0 && (
                <Section title="Coming up">
                  <TripList trips={current} today={today} />
                </Section>
              )}
              {following.length > 0 && (
                <Section title="Following" description="Friends who let you follow them from home.">
                  <Stack gap="xs">
                    {following.map((f) => (
                      <FollowingCard key={`${String(f.trip_id)}-${f.person.id}`} following={f} today={today} />
                    ))}
                  </Stack>
                </Section>
              )}
              {data && data.past.length > 0 && (
                <Section title="Past trips">
                  <TripList trips={data.past} today={today} />
                </Section>
              )}
            </>
          )}
        </Stack>
      </Container>
    </PageShell>
  );
}

function TripList({
  trips,
  today,
}: {
  readonly trips: readonly TripSummaryDto[];
  readonly today: string;
}): JSX.Element {
  return (
    <Stack gap="xs">
      {trips.map((t) => (
        <TripCard key={t.id} trip={t} today={today} />
      ))}
    </Stack>
  );
}

/** An invite: who asked, to what and when; "See the trip" opens the page where they answer. */
function InviteRow({ trip }: { readonly trip: TripSummaryDto }): JSX.Element {
  const link = { to: '/trips/$tripId', params: { tripId: String(trip.id) } } as const;
  const who = trip.invited_by ? `${trip.invited_by.name} invited you` : 'You’re invited';
  return (
    <Group justify="space-between" gap="sm" role="group" aria-label={`${who}: ${trip.name}`}>
      <Group gap="sm" wrap="nowrap" align="flex-start" style={{ minWidth: 0 }}>
        {trip.invited_by && (
          <UserAvatar name={trip.invited_by.name} image={trip.invited_by.image} size={36} aria-hidden />
        )}
        <Stack gap={0} style={{ minWidth: 0 }}>
          <Text size="sm" fw={600}>
            {who}
          </Text>
          <AnchorLink {...link} size="sm" style={{ overflowWrap: 'anywhere' }}>
            {trip.name}
          </AnchorLink>
          <Text size="xs" c="dimmed">
            {tripDatesLabel(trip)}
          </Text>
        </Stack>
      </Group>
      <ButtonLink {...link} size="xs" mih={36} aria-label={`See the trip: ${trip.name}`}>
        See the trip
      </ButtonLink>
    </Group>
  );
}

/** A friend's trip this user follows from home: whose, when, and whether they are overdue or home; it opens their part of it. */
function FollowingCard({
  following: f,
  today,
}: {
  readonly following: TripFollowingDto;
  readonly today: string;
}): JSX.Element {
  const title = `${firstName(f.person.name)}’s trip`;
  const about = f.overdue ? 'Overdue' : f.home ? 'Home safe' : whenLabel(f, today);
  return (
    <Paper withBorder radius="md" component="article" aria-label={title}>
      <CardLink to="/trips/$tripId" params={{ tripId: String(f.trip_id) }} p="sm" w="100%" style={{ display: 'block' }}>
        <Group justify="space-between" wrap="nowrap" gap="sm">
          <Stack gap={2} style={{ minWidth: 0 }}>
            <Text fw={600} lineClamp={2}>
              {title}
            </Text>
            <Text size="sm">{tripDatesLabel(f)}</Text>
            {about && (
              <Text size="sm" {...(f.overdue ? { c: 'red', fw: 600 } : { c: 'dimmed' })}>
                {about}
              </Text>
            )}
          </Stack>
          <Group gap="xs" wrap="nowrap">
            <UserAvatar name={f.person.name} image={f.person.image} size={26} aria-hidden />
            <IconChevronRight size={18} aria-hidden />
          </Group>
        </Group>
      </CardLink>
    </Paper>
  );
}

/** One trip: its name, dates, areas, when it starts, who hasn't answered, and who is going; the whole card opens it. */
function TripCard({ trip, today }: { readonly trip: TripSummaryDto; readonly today: string }): JSX.Element {
  const when = whenLabel(trip, today);
  // Once a trip is over, nobody is waited for.
  const about = when === null ? null : [when, waitingLabel(trip.waiting)].filter((p) => p !== null).join(' · ');
  return (
    <Paper withBorder radius="md" component="article" aria-label={trip.name}>
      <CardLink to="/trips/$tripId" params={{ tripId: String(trip.id) }} p="sm" w="100%" style={{ display: 'block' }}>
        <Group justify="space-between" wrap="nowrap" gap="sm">
          <Stack gap={2} style={{ minWidth: 0 }}>
            <Text fw={600} lineClamp={2}>
              {trip.name}
            </Text>
            <Text size="sm">{tripDatesLabel(trip)}</Text>
            {trip.areas.length > 0 && (
              <Text size="sm" c="dimmed" lineClamp={2}>
                {trip.areas.join(', ')}
              </Text>
            )}
            {about && (
              <Text size="sm" c="dimmed">
                {about}
              </Text>
            )}
          </Stack>
          <Group gap="xs" wrap="nowrap">
            <Faces people={trip.people} size={26} />
            <IconChevronRight size={18} aria-hidden />
          </Group>
        </Group>
      </CardLink>
    </Paper>
  );
}
