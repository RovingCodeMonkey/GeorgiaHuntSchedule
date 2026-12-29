import { Outlet } from '@tanstack/react-router';
import { Fragment, type JSX } from 'react';
import { usePageUserId } from '../auth/session';

/**
 * What every signed-in page is drawn in. What is typed, ticked or open there is one user's: the page starts anew when it
 * becomes someone else's. Not when the site confirms the user whose copies on the phone it opened from.
 */
export function SignedInPages(): JSX.Element {
  return (
    <Fragment key={usePageUserId()}>
      <Outlet />
    </Fragment>
  );
}
