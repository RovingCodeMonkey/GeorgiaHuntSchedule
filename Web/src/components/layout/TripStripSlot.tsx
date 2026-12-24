import { lazy, Suspense, type JSX } from 'react';
import { useMe } from '../../auth/session';
import classes from './layout.module.css';

/** Loaded only for someone whose trip is on. Where it can't load (no signal), the page goes on without it. */
const TripStrip = lazy(() => import('../trips/TripStrip').catch(() => ({ default: () => null })));

/** Under the header of the search, harvest and signed-in pages: the trip that is on (`trip_now`), with Check in. */
export function TripStripSlot(): JSX.Element | null {
  const trip = useMe().data?.user?.trip_now;
  if (!trip) return null;
  return (
    <div className={classes.stripSlot}>
      <Suspense fallback={<div className={classes.stripRoom} />}>
        <TripStrip key={trip.id} trip={trip} />
      </Suspense>
    </div>
  );
}
