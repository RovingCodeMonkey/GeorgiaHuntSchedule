import { Outlet } from '@tanstack/react-router';
import type { JSX } from 'react';
import { useMarksOwner } from '../marks/useMarks';

/** Every page: drops one user's marks and marked searches when another (or nobody) signs in. */
export function Root(): JSX.Element {
  useMarksOwner();
  return <Outlet />;
}
