const DAY = 24 * 60 * 60_000;

const lastSent = new WeakMap<object, Map<string, number>>();

/**
 * True the first time a key is seen in a day, per app instance (`deps`): notices go at most once a
 * day for the same key, so a request cancelled and sent again, or an invite repeated, emails the
 * same person once. In memory, so a restart forgets.
 */
export function onceADay(deps: object, key: string, now = Date.now()): boolean {
  let sent = lastSent.get(deps);
  if (!sent) {
    sent = new Map();
    lastSent.set(deps, sent);
  }
  const last = sent.get(key);
  if (last !== undefined && now - last < DAY) return false;
  if (sent.size > 10_000) for (const [k, at] of sent) if (now - at >= DAY) sent.delete(k);
  sent.set(key, now);
  return true;
}
