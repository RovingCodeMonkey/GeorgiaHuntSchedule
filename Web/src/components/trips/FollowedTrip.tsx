import type { FollowDto } from '@ga-hunts/api/rpc';
import { firstName } from '@ga-hunts/api/trip-events';
import { Button, Center, Group, Loader, Modal, SegmentedControl, Stack, Text } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useState, type JSX, type ReactNode } from 'react';
import { api, unwrap } from '../../api/client';
import { useDocumentTitle } from '../../hooks/useDocumentTitle';
import { NotifyCard } from '../../notify/NotifyCard';
import { isGone, staleSince, useFollowerHeard, useFollowing, useFriendRequests } from '../../trips/useFollow';
import { useTouch } from '../../trips/useTouch';
import { TRIPS_KEY, tripErrorText } from '../../trips/useTrips';
import { BackShell } from '../layout/BackShell';
import { useBreakpoints } from '../layout/useBreakpoints';
import { QueryErrorAlert } from '../QueryErrorAlert';
import { FollowView } from './FollowView';

/**
 * `/trips/$tripId` for someone who isn't on the trip: a friend who follows one of its members sees that member's part.
 * `missing` stands there for everyone else.
 */
export function FollowedTrip({
  tripId,
  missing,
}: {
  readonly tripId: number;
  readonly missing: JSX.Element;
}): JSX.Element {
  const found = useFollowing(tripId);
  const [picked, setPicked] = useState<number | null>(null);
  const { isDesktop } = useBreakpoints();
  const shown = found.data?.find((f) => f.id === picked) ?? found.data?.[0];
  if (isGone(found.error)) return missing;
  const shell = (title: string, body: ReactNode, fill = false): JSX.Element => (
    <BackShell title={title} back="trips" share={false} fillViewport={fill} body={body} />
  );
  if (!found.data || !shown) {
    if (found.data) return missing;
    return shell(
      '',
      found.error ? (
        <Stack p="md">
          <QueryErrorAlert title="Could not load this trip" error={found.error} onRetry={() => void found.refetch()} />
        </Stack>
      ) : (
        <Center p="xl">
          <Loader role="status" aria-label="Loading the trip" />
        </Center>
      ),
    );
  }
  const people = found.data;
  return shell(
    `${firstName(shown.person)}’s trip`,
    <Followed
      key={shown.id}
      tripId={tripId}
      follow={shown}
      asOf={staleSince(found)}
      above={
        people.length > 1 && (
          <SegmentedControl
            aria-label="Whom you follow"
            value={String(shown.id)}
            onChange={(id) => {
              setPicked(Number(id));
            }}
            data={people.map((f) => ({ value: String(f.id), label: firstName(f.person) }))}
          />
        )
      }
    />,
    isDesktop,
  );
}

function Followed({
  tripId,
  follow,
  asOf,
  above,
}: {
  readonly tripId: number;
  readonly follow: FollowDto;
  readonly asOf: Date | null;
  readonly above: ReactNode;
}): JSX.Element {
  const first = firstName(follow.person);
  useDocumentTitle(`${first}’s trip`);
  const queryClient = useQueryClient();
  const heard = useFollowerHeard(useFriendRequests(tripId, follow.id), follow.person);
  const { touch } = useTouch();
  const [asking, setAsking] = useState(false);
  return (
    <>
      <FollowView
        follow={follow}
        asOf={asOf}
        ends="you can see it until a week after everyone on the trip is home"
        onHeard={heard}
        onAskPreview={() =>
          unwrap(
            api.trips[':tripId'].following[':followerId'].ask.$get({
              param: { tripId: String(tripId), followerId: String(follow.id) },
            }),
          )
        }
        onAskSend={() =>
          unwrap(
            api.trips[':tripId'].following[':followerId'].ask.$post({
              param: { tripId: String(tripId), followerId: String(follow.id) },
            }),
          )
        }
        onAsked={() => {
          void queryClient.invalidateQueries({ queryKey: ['following', tripId] });
        }}
        above={
          <>
            {above}
            {follow.ended_at === null && (
              <NotifyCard tripId={tripId}>{`When ${first} checks in or is overdue.`}</NotifyCard>
            )}
          </>
        }
        below={
          <Group>
            <Button
              variant="default"
              style={touch}
              onClick={() => {
                setAsking(true);
              }}
            >
              Stop following {first}
            </Button>
          </Group>
        }
      />
      {asking && (
        <StopFollowingModal
          tripId={tripId}
          follow={follow}
          onClose={() => {
            setAsking(false);
          }}
        />
      )}
    </>
  );
}

function StopFollowingModal({
  tripId,
  follow,
  onClose,
}: {
  readonly tripId: number;
  readonly follow: FollowDto;
  readonly onClose: () => void;
}): JSX.Element {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const first = firstName(follow.person);
  const stop = async (): Promise<void> => {
    setBusy(true);
    try {
      const param = { tripId: String(tripId), followerId: String(follow.id) };
      await unwrap(api.trips[':tripId'].following[':followerId'].$delete({ param }));
      void queryClient.invalidateQueries({ queryKey: TRIPS_KEY });
      await navigate({ to: '/trips' });
    } catch (error) {
      setBusy(false);
      notifications.show({ color: 'red', message: tripErrorText(error) });
    }
  };
  return (
    <Modal
      opened
      onClose={onClose}
      title={`Stop following ${first}?`}
      centered
      closeButtonProps={{ 'aria-label': 'Close' }}
    >
      <Stack gap="sm">
        <Text size="sm">
          You no longer see {first}’s trip, and hear nothing if {first} is overdue. Only {first} can let you follow it
          again.
        </Text>
        <Group justify="flex-end" gap="xs">
          <Button variant="default" onClick={onClose}>
            Cancel
          </Button>
          <Button color="red" loading={busy} onClick={() => void stop()}>
            Stop following
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
