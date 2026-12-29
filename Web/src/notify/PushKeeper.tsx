import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useMe } from '../auth/session';
import { keepOn } from './browserPush';
import { setPushOn } from './pushOn';

/** Keeps notifications working on a phone where they were turned on (`keepOn`). Shows nothing. */
export default function PushKeeper(): null {
  const queryClient = useQueryClient();
  const user = useMe().data?.user;
  const id = user?.id;
  const key = user?.push?.key;
  const on = user?.push?.on ?? false;
  useEffect(() => {
    // Signed out, or the site sends none now: they go on with the next sign-in.
    if (id === undefined || key === undefined) return;
    void keepOn(id, { key, on }).then(
      (now) => {
        if (now !== on) setPushOn(queryClient, id, now);
      },
      // No signal, or a browser that won't just now: the next page looks again.
      () => undefined,
    );
  }, [id, key, on, queryClient]);
  return null;
}
