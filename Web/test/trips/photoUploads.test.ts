/** Sending the photos that wait on the phone: whose, in what order, and what keeps or drops one. */
import { PAGE_USER_HEADER } from '@ga-hunts/api/page-user';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { useUiStore } from '../../src/state/ui';
import { keepPhotoUpload, pendingPhotoUploads, type PendingPhotoUpload } from '../../src/trips/phoneStore';
import { dropCopies } from '../../src/trips/copies';
import {
  flushPhotoUploads,
  onPhotoUploaded,
  queuePhotoUpload,
  removePendingPhotoUpload,
} from '../../src/trips/photoUploads';
import { DALE, SAM } from '../msw/trips';

const puts: string[] = [];
/** Whose each was said to be. */
const named: (string | null)[] = [];
/** What the site answers for a photo's address, by default that it has it. */
let answer: (photo: string) => Response | undefined = () => undefined;
const server = setupServer(
  http.put('*/api/trips/5/photos/:photo', ({ params, request }) => {
    const photo = String(params.photo);
    puts.push(`${photo}${new URL(request.url).search}`);
    named.push(request.headers.get(PAGE_USER_HEADER));
    return answer(photo) ?? HttpResponse.json({ photo: null });
  }),
);

beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' });
});
afterEach(() => {
  puts.length = 0;
  named.length = 0;
  answer = () => undefined;
});
afterAll(() => {
  server.close();
});

const blob = new Blob(['jpeg'], { type: 'image/jpeg' });
const photo = (photoId: number, over: Partial<PendingPhotoUpload> = {}): PendingPhotoUpload => ({
  key: `5/${String(photoId)}`,
  userId: SAM.id,
  tripId: 5,
  photoId,
  thumb: blob,
  full: blob,
  attempts: 0,
  error: null,
  at: new Date().toISOString(),
  ...over,
});
const left = async (): Promise<number[]> => (await pendingPhotoUploads()).map((i) => i.photoId);

describe('photos that wait', () => {
  it('go with their trip’s copy, also when it is over before the month in which one is given up', async () => {
    const hours = (n: number): string => new Date(Date.now() + n * 3_600_000).toISOString();
    await keepPhotoUpload(photo(1, { until: hours(-1) }));
    await keepPhotoUpload(photo(2, { until: hours(1) }));
    // Kept by an older release.
    await keepPhotoUpload(photo(3));
    await dropCopies('over');
    expect(await left()).toEqual([2, 3]);
    await removePendingPhotoUpload(5, 2);
    await removePendingPhotoUpload(5, 3);
  });

  it('go one after another, the small one first, and only this user’s', async () => {
    await keepPhotoUpload(photo(1));
    await keepPhotoUpload(photo(2, { userId: DALE.id }));
    await keepPhotoUpload(photo(3));
    const uploaded = vi.fn();
    const stop = onPhotoUploaded(uploaded);
    await flushPhotoUploads(SAM.id);
    stop();
    expect(puts).toEqual(['1?size=thumb', '1', '3?size=thumb', '3']);
    // The browser may have someone else's sign-in by now: the site refuses the photo then, and it stays here.
    expect(named).toEqual([SAM.id, SAM.id, SAM.id, SAM.id]);
    expect(await left()).toEqual([2]);
    expect(uploaded.mock.calls).toEqual([[5], [5]]);
  });

  it('stay when the sign-in ended, untouched, and go once their user is back', async () => {
    await keepPhotoUpload(photo(1));
    await keepPhotoUpload(photo(2));
    answer = () => new HttpResponse(null, { status: 401 });
    await flushPhotoUploads(SAM.id);
    // The second would get the same answer.
    expect(puts).toEqual(['1?size=thumb']);
    expect(await pendingPhotoUploads()).toMatchObject([
      { photoId: 1, attempts: 0, error: null },
      { photoId: 2, attempts: 0, error: null },
    ]);
    answer = () => undefined;
    await flushPhotoUploads(SAM.id);
    expect(await left()).toEqual([]);
  });

  it('one the site is too busy for doesn’t hold up the next, one it refuses says why, one whose message is gone goes', async () => {
    for (const id of [1, 2, 3, 4]) await keepPhotoUpload(photo(id));
    answer = (id) => {
      if (id === '1') return new HttpResponse(null, { status: 503 });
      if (id === '2') return HttpResponse.json({ error: { message: 'Not a photo' } }, { status: 400 });
      return id === '3' ? new HttpResponse(null, { status: 404 }) : undefined;
    };
    await flushPhotoUploads(SAM.id);
    expect(await pendingPhotoUploads()).toMatchObject([
      { photoId: 1, attempts: 1, error: null },
      { photoId: 2, error: 'Not a photo' },
    ]);
    // The refused one waits for its user's "Try again".
    puts.length = 0;
    await flushPhotoUploads(SAM.id);
    expect(puts).toEqual(['1?size=thumb']);
  });

  it('one whose answer was lost is there already: its other size still goes, and it counts as sent', async () => {
    for (const id of [1, 2]) await keepPhotoUpload(photo(id));
    const there = () =>
      HttpResponse.json(
        { error: { code: 'ALREADY_UPLOADED', message: 'This photo is already there' } },
        { status: 409 },
      );
    // The first got only its small size through, the second both.
    answer = (id) => (id === '2' || puts.length === 1 ? there() : undefined);
    const uploaded = vi.fn();
    const stop = onPhotoUploaded(uploaded);
    await flushPhotoUploads(SAM.id);
    stop();
    expect(puts).toEqual(['1?size=thumb', '1', '2?size=thumb', '2']);
    expect(await left()).toEqual([]);
    expect(uploaded.mock.calls).toEqual([[5], [5]]);
  });

  it('one refused with another conflict waits, and says why', async () => {
    await keepPhotoUpload(photo(1));
    answer = () =>
      HttpResponse.json({ error: { code: 'CONFLICT', message: 'This message was reported' } }, { status: 409 });
    await flushPhotoUploads(SAM.id);
    expect(await pendingPhotoUploads()).toMatchObject([{ photoId: 1, error: 'This message was reported' }]);
  });

  it('one added while others go is sent in the same run, and has every page keep trying', async () => {
    await keepPhotoUpload(photo(1));
    answer = (id) => {
      if (id === '1' && puts.length === 1) {
        const until = new Date(Date.now() + 60_000).toISOString();
        void queuePhotoUpload({ userId: SAM.id, tripId: 5, photoId: 2, thumb: blob, full: blob, until });
      }
      return undefined;
    };
    await flushPhotoUploads(SAM.id);
    expect(puts).toEqual(['1?size=thumb', '1', '2?size=thumb', '2']);
    expect(useUiStore.getState().tripsOnPhone).toBe(true);
  });
});
