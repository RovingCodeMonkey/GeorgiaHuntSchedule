/** Which addresses the service worker opens how. The build (`vite.precache.ts`) and the worker (`sw.ts`) share these. */

/** Answered by the server, never by the app. */
export const SERVER_ADDRESSES: readonly RegExp[] = [/^\/(?:api|og)\//, /^\/(?:robots\.txt|sitemap\.xml)$/];

/** Pages only signed-in people open, whose files a first visit doesn't keep (`ON_DEMAND_PAGES` in `vite.precache.ts`). */
export const ON_DEMAND_ADDRESSES = /^\/(admin|account|friends|trips|t)([/?#]|$)/;

/** Of those, the ones that open without a connection for someone who has a trip: the list, and one trip. */
export const TRIP_ADDRESSES = /^\/trips(?:\/\d+)?\/?$/;

/** The `revision` that marks a file of the trips' pages in the list the build gives the worker. */
export const TRIP_PAGES = 'trip-pages';
