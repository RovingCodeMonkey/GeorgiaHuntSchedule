/**
 * Whose page a trip request comes from (`@ga-hunts/api/trip-user`), and signing out. A page left open can belong to someone who
 * signed out since: the browser sends whoever's sign-in it has now, and only this header says for whom the page meant it. It
 * only ever refuses: the session decides who is asking.
 * Nothing is imported here: the service worker uses it, and every visitor downloads that.
 */
export const TRIP_USER_HEADER = 'X-Trip-User';
