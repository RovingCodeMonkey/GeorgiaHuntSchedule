import '@mantine/dates/styles.layer.css';
import type { DayRange } from '@ga-hunts/api/days';
import { MAX_TRIP_NAME, MAX_TRIP_PEOPLE } from '@ga-hunts/api/trips';
import { Button, Checkbox, Container, Group, Loader, Stack, Text, TextInput, Title } from '@mantine/core';
import { DatePickerInput } from '@mantine/dates';
import { getRouteApi, useNavigate } from '@tanstack/react-router';
import { useMemo, useState, type JSX } from 'react';
import { useMe } from '../../auth/session';
import { PageShell } from '../../components/layout/PageShell';
import { QueryErrorAlert } from '../../components/QueryErrorAlert';
import { Section } from '../../components/Section';
import { FriendTicks } from '../../components/trips/PeopleTab';
import { TripPicker } from '../../components/trips/TripPicker';
import { useTouch } from '../../trips/useTouch';
import { useFriendMarks, useFriends } from '../../friends/useFriends';
import { useDocumentTitle } from '../../hooks/useDocumentTitle';
import { useFreeDays } from '../../marks/useFreeDays';
import { useMyMarks } from '../../marks/useMarks';
import { todayIso } from '../../search/when';
import {
  bookedByGoing,
  datesFrom,
  datesProblem,
  freeSets,
  friendGoing,
  goingHunts,
  NO_PICKS,
  pickedRanges,
  tripName,
  type TripPicks,
} from '../../trips/core/newTrip';
import { useCreateTrip } from '../../trips/useTrips';

const route = getRouteApi('/signed-in/trips/new');

/** Starts empty when someone else signs in here: what was typed and ticked is the last user's. */
export function NewTripPage(): JSX.Element {
  return <NewTrip key={useMe().data?.user?.id} />;
}

/**
 * New trip, on one page: tick Going hunts and free days (what is ticked is for everyone), or a place without a
 * hunt; the name and dates follow what is ticked until the user changes them. Friends ticked get an invite when the
 * trip is made.
 */
function NewTrip(): JSX.Element {
  useDocumentTitle('New trip');
  const { hunt: openedFrom } = route.useSearch();
  const navigate = useNavigate();
  const today = todayIso();
  const marks = useMyMarks();
  const freeDays = useFreeDays();
  const hunts = useMemo(() => goingHunts(marks.marks, today), [marks.marks, today]);
  const free = useMemo(
    () => freeSets(freeDays.days, bookedByGoing(marks.marks), today),
    [freeDays.days, marks.marks, today],
  );
  // Untouched, the picks are the hunts it was opened from (when they are Going hunts), else nothing.
  const [chosen, setPicks] = useState<TripPicks | null>(null);
  const initialHunts = useMemo(() => {
    if (!openedFrom || openedFrom.length === 0) return [];
    const valid = new Set(hunts.map((h) => h.mark.hunt_id));
    return openedFrom.filter((id) => valid.has(id));
  }, [openedFrom, hunts]);
  const picks: TripPicks = chosen ?? (initialHunts.length > 0 ? { hunts: initialHunts, free: {} } : NO_PICKS);
  const [somewhere, setSomewhere] = useState(false);
  const [name, setName] = useState<string | null>(null);
  const [dates, setDates] = useState<DayRange | null>(null);
  const [invite, setInvite] = useState<readonly string[]>([]);
  const [tried, setTried] = useState(false);
  const friends = useFriends().data?.friends ?? [];
  // Friends' marks come one hunt year at a time: that of the first hunt ticked says who is going too.
  const year = hunts.find((h) => picks.hunts.includes(h.mark.hunt_id))?.mark.season_start_year ?? null;
  const friendMarks = useFriendMarks(year).data?.marks;
  const { create, creating } = useCreateTrip();
  const { touch } = useTouch();

  const places = hunts.filter((h) => picks.hunts.includes(h.mark.hunt_id)).map((h) => h.mark.location_name);
  const suggestedName = tripName(places);
  const suggestedDates = datesFrom(pickedRanges(picks, hunts, free));
  const shownName = name ?? suggestedName;
  const shownDates = dates ?? suggestedDates;
  const problem = datesProblem(shownDates);
  const nothing = picks.hunts.length === 0 && Object.keys(picks.free).length === 0 && !somewhere;

  const submit = async (): Promise<void> => {
    setTried(true);
    if (problem || !shownDates || nothing || shownName.trim() === '') return;
    const id = await create({
      name: shownName.trim(),
      from: shownDates.from,
      to: shownDates.to,
      hunts: picks.hunts.map((hunt_id) => ({ hunt_id })),
      ...(invite.length > 0 ? { invite: [...invite] } : {}),
    });
    if (id === null) return;
    await navigate({
      to: '/trips/$tripId',
      params: { tripId: String(id) },
      search: somewhere ? { add: 'pin' } : {},
    });
  };

  return (
    <PageShell>
      <Container size="sm" px={0}>
        <Stack gap="lg" pb="xl">
          <Title order={1} size="h2">
            New trip
          </Title>
          {marks.error ? (
            <QueryErrorAlert
              title="Could not load your hunts"
              error={marks.error}
              onRetry={() => void marks.refetch()}
            />
          ) : marks.isPending || freeDays.isPending ? (
            <Loader role="status" aria-label="Loading your hunts and free days" />
          ) : (
            <>
              <Section
                title="What’s in this trip?"
                description="Tick the hunts and free days for everyone. You can add plans of your own on the trip’s page."
              >
                <TripPicker hunts={hunts} free={free} picks={picks} onChange={setPicks} />
                <Stack gap={4}>
                  <Text fw={600} size="sm">
                    Somewhere else
                  </Text>
                  <Checkbox
                    checked={somewhere}
                    onChange={(e) => {
                      setSomewhere(e.currentTarget.checked);
                    }}
                    label="Add a place"
                    description="A park, a trail, a friend’s land: you put the pin on the map next."
                  />
                </Stack>
                {tried && nothing && (
                  <Text size="sm" c="red" role="alert">
                    Tick a hunt, some free days, or a place.
                  </Text>
                )}
              </Section>
              <Section title="Name and dates">
                <TextInput
                  label="Name"
                  value={shownName}
                  maxLength={MAX_TRIP_NAME}
                  onChange={(e) => {
                    setName(e.currentTarget.value);
                  }}
                  error={tried && shownName.trim() === '' ? 'Give the trip a name.' : undefined}
                />
                <DatePickerInput
                  type="range"
                  label="Dates"
                  description="From what you ticked. Make them longer if you’re traveling the day before."
                  placeholder="Pick the first and last day"
                  value={[shownDates?.from ?? null, shownDates?.to ?? null]}
                  onChange={([from, to]) => {
                    if (from && to) setDates({ from, to });
                  }}
                  allowSingleDateInRange
                  firstDayOfWeek={1}
                  valueFormat="ddd, MMM D, YYYY"
                  minDate={today}
                  error={shownDates || tried ? problem : undefined}
                />
              </Section>
              {friends.length > 0 && (
                <Section
                  title="Who’s coming?"
                  description="They get an invite when you create the trip, and choose which hunts they’re in for."
                >
                  <FriendTicks
                    label="Who’s coming?"
                    friends={friends.map((f) => f.user)}
                    picked={invite}
                    onPick={setInvite}
                    max={MAX_TRIP_PEOPLE - 1}
                    about={(id) => friendGoing(id, picks.hunts, friendMarks ?? [])}
                  />
                </Section>
              )}
              <Group justify="flex-end" gap="xs">
                <Button
                  variant="default"
                  style={touch}
                  onClick={() => {
                    void navigate({ to: '/trips' });
                  }}
                >
                  Cancel
                </Button>
                <Button style={touch} loading={creating} onClick={() => void submit()}>
                  {invite.length > 0 ? `Create trip and invite ${String(invite.length)}` : 'Create trip'}
                </Button>
              </Group>
            </>
          )}
        </Stack>
      </Container>
    </PageShell>
  );
}
