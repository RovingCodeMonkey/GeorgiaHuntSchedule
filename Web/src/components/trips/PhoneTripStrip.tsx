import type { TripDto } from '@ga-hunts/api/rpc';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type JSX } from 'react';
import { showCopies } from '../../trips/copies';
import { tripNowOf } from '../../trips/core/waiting';
import { savedTrips } from '../../trips/phoneStore';
import { useNow } from '../../trips/useNow';
import { PHONE_USER_KEY } from '../../trips/useTrips';
import TripStrip from './TripStrip';

/** The strip of a trip that is on, from the phone's own copy, while the site can't say which one is (`TripStripSlot`). */
export default function PhoneTripStrip(): JSX.Element | null {
  const queryClient = useQueryClient();
  const now = useNow();
  const [trips, setTrips] = useState<readonly TripDto[]>([]);
  useEffect(() => {
    let gone = false;
    void showCopies(queryClient).then(async (user) => {
      if (!user) return;
      const saved = await savedTrips();
      if (gone) return;
      queryClient.setQueryData(PHONE_USER_KEY, user);
      setTrips(saved.filter((s) => s.user.id === user.id).map((s) => s.trip));
    });
    return () => {
      gone = true;
    };
  }, [queryClient]);
  const on = trips.flatMap((trip) => tripNowOf(trip, now) ?? []).at(0);
  return on ? <TripStrip key={on.id} trip={on} /> : null;
}
