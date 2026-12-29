/** What the service worker (`sw/sw.ts`) keeps of trips. Every page imports this: nothing else belongs here. */

function tellWorker(type: 'drop-trip-photos' | 'drop-trip-pages'): void {
  if (!('serviceWorker' in navigator)) return;
  void navigator.serviceWorker.ready
    .then((registration) => {
      registration.active?.postMessage({ type });
    })
    .catch(() => undefined);
}

/** Forgets the trips' small photos. The worker shows them without asking the site who is looking, so they go with every change of user. */
export function dropTripPhotos(): void {
  tellWorker('drop-trip-photos');
}

/** Signing out: forgets the photos and the trips' pages, all that it keeps beside the public site. */
export function dropTripCaches(): void {
  tellWorker('drop-trip-pages');
}
