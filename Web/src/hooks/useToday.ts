import { useSyncExternalStore } from 'react';
import { todayIso } from '../search/when';

let day = todayIso();

/**
 * The user's date (YYYY-MM-DD), for searches. They carry it, and their answers never go stale by themselves, so a page
 * left open has to ask a new question when the day changes: within a minute, or as soon as it is looked at again.
 *
 * Without a connection an open page stays on the day it was on: the new day's answers can't be fetched, and yesterday's
 * list under the offline banner is of more use in the woods than none.
 */
export function useToday(): string {
  return useSyncExternalStore(subscribe, readDay);
}

function readDay(): string {
  if (navigator.onLine) day = todayIso();
  return day;
}

function subscribe(onChange: () => void): () => void {
  const timer = window.setInterval(onChange, 60_000);
  document.addEventListener('visibilitychange', onChange);
  window.addEventListener('online', onChange);
  return () => {
    window.clearInterval(timer);
    document.removeEventListener('visibilitychange', onChange);
    window.removeEventListener('online', onChange);
  };
}
