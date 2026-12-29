/**
 * Has the service worker (`sw/sw.ts`) forget the trips' small photos. It shows them without asking the site who is looking, so
 * they go with every change of user. Every page imports this: nothing else belongs here.
 */
export function dropTripPhotos(): void {
  if (!('serviceWorker' in navigator)) return;
  void navigator.serviceWorker.ready
    .then((registration) => {
      registration.active?.postMessage({ type: 'drop-trip-photos' });
    })
    .catch(() => undefined);
}
