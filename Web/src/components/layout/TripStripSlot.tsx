import { lazy, Suspense, type JSX } from 'react';
import { useMe } from '../../auth/session';
import { useUiStore } from '../../state/ui';
import classes from './layout.module.css';

/** Loaded only for someone whose trip is on. Where it can't load (no signal), the page goes on without it. */
const TripStrip = lazy(() => import('../trips/TripStrip').catch(() => ({ default: () => null })));
const PhoneTripStrip = lazy(() => import('../trips/PhoneTripStrip').catch(() => ({ default: () => null })));

/**
 * Under the header of the search, harvest and signed-in pages: the trip that is on (`trip_now`), with Check in. Without signal
 * it comes from the copy on the phone, if there is one.
 */
export function TripStripSlot(): JSX.Element | null {
  const me = useMe();
  const kept = useUiStore((s) => s.tripsOnPhone);
  const user = me.data?.user;
  const trip = user?.trip_now;
  const unanswered = me.data === undefined && (me.isError || me.fetchStatus === 'paused');
  if (!trip && !(kept && unanswered)) return null;
  return (
    <div className={classes.stripSlot}>
      <Suspense fallback={<div className={classes.stripRoom} />}>
        {/* Its Check in sheet is one user's: the next one can be on the same trip. */}
        {trip ? <TripStrip key={`${user.id} ${String(trip.id)}`} trip={trip} /> : <PhoneTripStrip />}
      </Suspense>
    </div>
  );
}
