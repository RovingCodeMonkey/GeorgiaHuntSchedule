import type { TripSummaryDto } from '@ga-hunts/api/rpc';
import { Container, Group, Loader, Paper, Stack, Text, Title } from '@mantine/core';
import { IconChevronRight, IconMap2, IconPlus } from '@tabler/icons-react';
import type { JSX } from 'react';
import { ButtonLink } from '../../components/ButtonLink';
import { CardLink } from '../../components/CardLink';
import { EmptyState } from '../../components/EmptyState';
import { PageShell } from '../../components/layout/PageShell';
import { QueryErrorAlert } from '../../components/QueryErrorAlert';
import { Section } from '../../components/Section';
import { Faces } from '../../components/trips/Faces';
import { useDocumentTitle } from '../../hooks/useDocumentTitle';
import { todayIso } from '../../search/when';
import { tripDatesLabel, whenLabel } from '../../trips/plan';
import { useTrips } from '../../trips/useTrips';

/** The user's trips: on now, coming up and past, and New trip. Invites come with people (a later change). */
export function TripsPage(): JSX.Element {
  useDocumentTitle('Trips');
  const trips = useTrips();
  const today = todayIso();
  const data = trips.data;
  const current = data ? [...data.now, ...data.coming] : [];
  const empty = data !== undefined && current.length === 0 && data.past.length === 0;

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
          ) : trips.error ? (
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
              {current.length > 0 && (
                <Section title="Coming up">
                  <TripList trips={current} today={today} />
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

/** One trip: its name, dates, areas, when it starts, and who is going; the whole card opens it. */
function TripCard({ trip, today }: { readonly trip: TripSummaryDto; readonly today: string }): JSX.Element {
  const when = whenLabel(trip, today);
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
            {when && (
              <Text size="sm" c="dimmed">
                {when}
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
