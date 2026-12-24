import { useEffect, useState } from 'react';

const MINUTE_MS = 60_000;

/** The time, moving on each minute and on coming back to the page, for what a trip's page says about now. */
export function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const tick = (): void => {
      setNow(new Date());
    };
    const timer = setInterval(tick, MINUTE_MS);
    // A phone in a pocket stops the timer.
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, []);
  return now;
}
