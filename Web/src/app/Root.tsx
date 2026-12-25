import { Outlet } from '@tanstack/react-router';
import { lazy, Suspense, type JSX } from 'react';
import { useMe } from '../auth/session';
import { useMarksOwner } from '../marks/useMarks';
import { useUiStore } from '../state/ui';

/** Loaded only for someone whose trip is on or near, or whose phone still has one. Without its file the page goes on. */
const TripKeeper = lazy(() => import('../trips/TripKeeper').catch(() => ({ default: () => null })));

/** Every page: drops one user's marks and marked searches when another (or nobody) signs in, and keeps trips on the phone. */
export function Root(): JSX.Element {
  useMarksOwner();
  const near = (useMe().data?.user?.phone_trips.length ?? 0) > 0;
  const kept = useUiStore((s) => s.tripsOnPhone);
  return (
    <>
      <Outlet />
      {(near || kept) && (
        <Suspense fallback={null}>
          <TripKeeper />
        </Suspense>
      )}
    </>
  );
}
