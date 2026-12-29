/**
 * Whose page a request comes from (`@ga-hunts/api/page-user`). A page left open can belong to someone who signed out since: the
 * browser sends whoever's sign-in it has now, and only this header says for whom the page meant it. It only ever refuses: the
 * session decides who is asking.
 * Nothing is imported here: the service worker uses it, and every visitor downloads that.
 */
export const PAGE_USER_HEADER = 'X-Page-User';
