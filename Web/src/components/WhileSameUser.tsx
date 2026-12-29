import { useEffect, useState, type JSX, type ReactNode } from 'react';
import { usePageUserId } from '../auth/session';

/**
 * What a user opened on a public page and fills in there. Once the page is someone else's it is gone at once, with what was
 * typed, and `onGone` tells whoever opened it. The pages behind sign-in start afresh by themselves (`SignedInPages`).
 */
export function WhileSameUser({
  onGone,
  children,
}: {
  readonly onGone: () => void;
  readonly children: ReactNode;
}): JSX.Element | null {
  const user = usePageUserId();
  const [opener] = useState(user);
  const gone = user !== opener;
  useEffect(() => {
    if (gone) onGone();
  }, [gone, onGone]);
  return gone ? null : <>{children}</>;
}
