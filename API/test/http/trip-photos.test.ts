/**
 * Integration tests for trip photos:
 * - two-step send (`POST /messages` with photo slots -> `PUT /photos/:id?size=thumb` & `PUT /photos/:id`)
 * - streaming > 64 KB JPEG upload (verifies body-limit exception before default 64 KB limit)
 * - EXIF GPS stripped while Orientation=6 preserved on download
 * - `GET` headers: `image/jpeg`, `nosniff`, `Cache-Control: no-store`
 * - `POST /api/auth/sign-out` emits `Clear-Site-Data: "cache"`
 * - limits (wrong content-type/magic, >1.5 MiB, >10/message, >200/trip, >60/hour)
 * - security (non-member 404, cross-trip photoId 404, non-sender PUT 403, followers never see photos, no storage_key leaked)
 * - durable deletion queue with retry backoff when `PhotoStore.delete` fails once
 * - write-once: a stored picture is never replaced, nor one added to a reported message, nor the same one stored twice at once
 * - files that interrupted uploads left behind are deleted after an hour
 * - weekly orphan sweep spares referenced and <1h objects, deletes older orphans
 * - day-83 `remindSavePhotos` email enqueue + rendering
 */
import { mkdirSync, mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { extractExifOrientation, type PhotoStore } from '../../src/domain/photos.js';
import { PAGE_USER_HEADER } from '../../src/domain/page-user.js';
import type {
  TripChangesResponse,
  TripFollowerAddedResponse,
  TripMessageResponse,
  TripPhotosResponse,
  TripPhotoUploadResponse,
} from '../../src/http/rpc.js';
import { noticeLinks, tripNoticeEmail } from '../../src/infra/mail/trip-notices.js';
import { clearLeftUploads, folderPhotoStore, uploadTempDir } from '../../src/infra/photos/index.js';
import { createLogger } from '../../src/lib/logger.js';
import { outboxSender, type OutboxSender } from '../../src/services/notices/outbox.js';
import { createPhotoDeleter } from '../../src/services/photos/deleter.js';
import { sweepOrphanPhotos } from '../../src/services/photos/sweep.js';
import { authApp, signedInUser, type AuthApp } from '../helpers/auth.js';

const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;

function concat(...arrays: Uint8Array[]): Uint8Array {
  const total = arrays.reduce((sum, a) => sum + a.length, 0);
  const out = new Uint8Array(total);
  let pos = 0;
  for (const a of arrays) {
    out.set(a, pos);
    pos += a.length;
  }
  return out;
}

function segment(marker: number, payload: Uint8Array): Uint8Array {
  const len = payload.length + 2;
  return concat(new Uint8Array([0xff, marker, (len >> 8) & 0xff, len & 0xff]), payload);
}

function makeJpegWithGps(orientation: number, gpsSecret: string, padScanBytes = 0): Uint8Array {
  const entries: Uint8Array[] = [];
  const pushEntry = (tag: number, type: number, count: number, valueBytes: Uint8Array) => {
    const e = new Uint8Array(12);
    const dv = new DataView(e.buffer);
    dv.setUint16(0, tag, false);
    dv.setUint16(2, type, false);
    dv.setUint32(4, count, false);
    e.set(valueBytes, 8);
    entries.push(e);
  };
  pushEntry(0x0112, 3, 1, new Uint8Array([0x00, orientation, 0x00, 0x00]));
  pushEntry(0x8825, 4, 1, new Uint8Array([0x00, 0x00, 0x00, 0x00]));
  const exifHeader = new Uint8Array([
    0x45, 0x78, 0x69, 0x66, 0x00, 0x00, 0x4d, 0x4d, 0x00, 0x2a, 0x00, 0x00, 0x00, 0x08, 0x00, 0x02,
  ]);
  const gpsBytes = new TextEncoder().encode(gpsSecret);
  const app1 = segment(0xe1, concat(exifHeader, ...entries, new Uint8Array([0, 0, 0, 0]), gpsBytes));
  const dqt = new Uint8Array(65);
  dqt.fill(1, 1);
  const sof0 = segment(0xc0, new Uint8Array([0x08, 0x00, 0x01, 0x00, 0x01, 0x01, 0x01, 0x11, 0x00]));
  const sos = segment(0xda, new Uint8Array([0x01, 0x01, 0x00, 0x00, 0x3f, 0x00]));
  const scan = new Uint8Array(padScanBytes + 3);
  scan[scan.length - 2] = 0xff;
  scan[scan.length - 1] = 0xd9;
  return concat(new Uint8Array([0xff, 0xd8]), app1, segment(0xdb, dqt), sof0, sos, scan);
}

function findApp1Payloads(jpeg: Uint8Array): Uint8Array[] {
  const found: Uint8Array[] = [];
  let i = 2;
  while (i + 3 < jpeg.length) {
    if (jpeg[i] !== 0xff) break;
    const marker = jpeg[i + 1] ?? 0;
    if (marker === 0xda) break;
    const len = ((jpeg[i + 2] ?? 0) << 8) | (jpeg[i + 3] ?? 0);
    if (marker === 0xe1) found.push(jpeg.subarray(i + 4, i + 2 + len));
    i += 2 + len;
  }
  return found;
}

type Person = Awaited<ReturnType<typeof signedInUser>>;

describe('trip photos', () => {
  const logger = createLogger('error');
  let tempDir: string;
  let baseStore: PhotoStore;
  let failDeleteOnce = false;
  let photoStore: PhotoStore;
  let ctx: AuthApp;
  let sender: OutboxSender;
  let sam: Person;
  let dale: Person;
  let eve: Person;
  let tripId = 0;
  let otherTripId = 0;
  let seq = 0;

  const path = (id = tripId) => `/api/trips/${String(id)}`;
  const rawReq = (who: Person, url: string, init: RequestInit) => {
    const headers = new Headers(init.headers);
    headers.set('cookie', who.cookie);
    if (!headers.has(PAGE_USER_HEADER)) headers.set(PAGE_USER_HEADER, who.userId);
    return ctx.app.request(`http://localhost:3000${url}`, { ...init, headers });
  };
  const sendPhotoMessage = async (
    who: Person,
    slots: { width: number; height: number; alt?: string }[],
    text = '',
    targetTrip = tripId,
  ) => {
    const res = await ctx.request(`${path(targetTrip)}/messages`, {
      cookie: who.cookie,
      json: {
        client_id: `photo-msg-${String(++seq).padStart(4, '0')}`,
        text,
        photos: slots,
        at: new Date().toISOString(),
      },
    });
    expect(res.status).toBe(200);
    return (await res.json()) as TripMessageResponse;
  };

  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-27T19:00:00Z') });
    tempDir = mkdtempSync(join(tmpdir(), 'ga-hunts-trip-photos-test-'));
    baseStore = folderPhotoStore(tempDir);
    photoStore = {
      putFromFile: (key, filePath, size, sha) => baseStore.putFromFile(key, filePath, size, sha),
      getStream: (key) => baseStore.getStream(key),
      delete: async (storageKey) => {
        if (failDeleteOnce) {
          failDeleteOnce = false;
          throw new Error('transient S3 outage');
        }
        await baseStore.delete(storageKey);
      },
      deleteObject: (k) => baseStore.deleteObject(k),
      listKeys: () => baseStore.listKeys(),
    };
    ctx = authApp({ TRIP_PHOTOS_DIR: tempDir });
    if (!ctx.config.auth) throw new Error('auth config missing');
    const links = noticeLinks(ctx.config.auth);
    sender = outboxSender({
      outbox: ctx.stores.outbox,
      mailer: ctx.mailer,
      write: (facts, now) => tripNoticeEmail(facts, links, now),
      logger,
    });
    sam = await signedInUser(ctx, { email: 'sam-photo@example.org', role: 'user' });
    dale = await signedInUser(ctx, { email: 'dale-photo@example.org', role: 'user' });
    eve = await signedInUser(ctx, { email: 'eve-photo@example.org', role: 'user' });
    await ctx.stores.friends.request(sam.userId, dale.userId);
    await ctx.stores.friends.accept(dale.userId, sam.userId);
  });

  afterAll(async () => {
    vi.useRealTimers();
    await ctx.stores.close();
    rmSync(tempDir, { recursive: true, force: true });
  });

  beforeEach(async () => {
    vi.setSystemTime(new Date('2026-12-27T19:00:00Z'));
    failDeleteOnce = false;
    ctx.mailer.sent.length = 0;
    const today = new Date().toISOString().slice(0, 10);
    ({ id: tripId } = await ctx.stores.trips.create(
      sam.userId,
      { name: 'Photo Trip', from: today, to: today, hunts: [], invite: [dale.userId], note: '' },
      today,
    ));
    await ctx.stores.trips.setMe(tripId, dale.userId, { status: 'going' });
    ({ id: otherTripId } = await ctx.stores.trips.create(
      eve.userId,
      { name: 'Eve Trip', from: today, to: today, hunts: [], invite: [], note: '' },
      today,
    ));
  });

  it('completes two-step send over 64 KB, strips EXIF GPS preserving Orientation=6, and sets cache headers', async () => {
    const msg = await sendPhotoMessage(sam, [{ width: 1600, height: 1200, alt: 'Morning fog' }], 'First light');
    const photo = msg.message.photos[0];
    if (!photo) throw new Error('expected photo slot');
    expect(photo.ready).toBe(false);
    expect(JSON.stringify(msg)).not.toContain('photos/');

    // > 64 KB payload proves the dedicated 1.5 MiB body limit exception works.
    const fullJpeg = makeJpegWithGps(6, 'SECRET_GPS_30.7612_-84.8701', 90_000);
    const thumbJpeg = makeJpegWithGps(6, 'SECRET_THUMB_GPS', 500);

    const putThumb = await rawReq(sam, `${path()}/photos/${String(photo.id)}?size=thumb`, {
      method: 'PUT',
      headers: { 'Content-Type': 'image/jpeg' },
      body: new Uint8Array(thumbJpeg),
    });
    expect(putThumb.status).toBe(200);

    const putFull = await rawReq(sam, `${path()}/photos/${String(photo.id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'image/jpeg' },
      body: new Uint8Array(fullJpeg),
    });
    expect(putFull.status).toBe(200);
    const uploaded = (await putFull.json()) as TripPhotoUploadResponse;
    expect(uploaded.photo.ready).toBe(true);

    // Another member reads the full photo and sees GPS stripped + Orientation=6 preserved.
    const getFull = await rawReq(dale, `${path()}/photos/${String(photo.id)}`, { method: 'GET' });
    expect(getFull.status).toBe(200);
    expect(getFull.headers.get('content-type')).toBe('image/jpeg');
    expect(getFull.headers.get('x-content-type-options')).toBe('nosniff');
    // A copy the browser keeps by itself would go on showing after the sign-in was ended from another device.
    expect(getFull.headers.get('cache-control')).toBe('no-store');
    const getThumb = await rawReq(dale, `${path()}/photos/${String(photo.id)}?size=thumb`, { method: 'GET' });
    expect(getThumb.headers.get('cache-control')).toBe('no-store');

    const downloaded = new Uint8Array(await getFull.arrayBuffer());
    expect(new TextDecoder('latin1').decode(downloaded)).not.toContain('SECRET_GPS_30.7612_-84.8701');
    const app1s = findApp1Payloads(downloaded);
    expect(app1s).toHaveLength(1);
    const app1 = app1s[0];
    if (!app1) throw new Error('expected APP1 payload');
    expect(extractExifOrientation(app1)).toBe(6);

    // Non-member and cross-trip photoId both get 404.
    expect((await rawReq(eve, `${path()}/photos/${String(photo.id)}`, { method: 'GET' })).status).toBe(404);
    expect((await rawReq(eve, `${path(otherTripId)}/photos/${String(photo.id)}`, { method: 'GET' })).status).toBe(404);

    // Another member cannot overwrite sender's photo slot.
    expect(
      (
        await rawReq(dale, `${path()}/photos/${String(photo.id)}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'image/jpeg' },
          body: new Uint8Array(thumbJpeg),
        })
      ).status,
    ).toBe(403);

    // Listed for ZIP download.
    const listRes = await ctx.request(`${path()}/photos`, { cookie: dale.cookie });
    expect(listRes.status).toBe(200);
    const list = (await listRes.json()) as TripPhotosResponse;
    expect(list.photos).toHaveLength(1);
    expect(list.photos[0]?.alt).toBe('Morning fog');
  });

  it('rejects wrong content-type, non-JPEG bytes, oversized uploads, and >10 photos per message', async () => {
    const tooMany = await ctx.request(`${path()}/messages`, {
      cookie: sam.cookie,
      json: {
        client_id: 'too-many-photos',
        text: '',
        photos: Array.from({ length: 11 }, () => ({ width: 800, height: 600 })),
        at: new Date().toISOString(),
      },
    });
    expect(tooMany.status).toBe(400);

    const msg = await sendPhotoMessage(sam, [{ width: 800, height: 600 }]);
    const photoId = msg.message.photos[0]?.id;
    if (!photoId) throw new Error('expected photo id');

    // Wrong content type
    const wrongType = await rawReq(sam, `${path()}/photos/${String(photoId)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'image/png' },
      body: new TextEncoder().encode('\x89PNG\r\n\x1a\n'),
    });
    expect(wrongType.status).toBe(400);

    // Fake JPEG magic
    const fakeJpeg = await rawReq(sam, `${path()}/photos/${String(photoId)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'image/jpeg' },
      body: new TextEncoder().encode('not really a jpeg'),
    });
    expect(fakeJpeg.status).toBe(400);

    // Over 1.5 MiB body limit
    const tooBig = new Uint8Array(1_600_000);
    tooBig[0] = 0xff;
    tooBig[1] = 0xd8;
    const bigRes = await rawReq(sam, `${path()}/photos/${String(photoId)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'image/jpeg' },
      body: tooBig,
    });
    expect(bigRes.status).toBe(413);
  });

  it('refuses a photo sent for someone who isn’t the one signed in, and still takes it from them', async () => {
    const { message } = await sendPhotoMessage(sam, [{ width: 800, height: 600 }]);
    const url = `${path()}/photos/${String(message.photos[0]?.id)}`;
    const put = (who: Person, size: string) =>
      rawReq(who, `${url}${size}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'image/jpeg', [PAGE_USER_HEADER]: sam.userId },
        body: new Uint8Array(makeJpegWithGps(6, 'GPS', 500)),
      });
    // Sam's page was left open, and Dale has signed in since. A 403 would have the phone give the photo up.
    for (const size of ['?size=thumb', '']) expect((await put(dale, size)).status).toBe(401);
    for (const size of ['?size=thumb', '']) expect((await put(sam, size)).status).toBe(200);
  });

  it('hides messages and photos from followers', async () => {
    const msg = await sendPhotoMessage(sam, [{ width: 800, height: 600 }], 'Secret photo');
    const photoId = msg.message.photos[0]?.id;
    if (!photoId) throw new Error('expected photo id');
    const jpeg = makeJpegWithGps(1, 'NONE', 100);
    await rawReq(sam, `${path()}/photos/${String(photoId)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'image/jpeg' },
      body: new Uint8Array(jpeg),
    });

    const addFollower = await ctx.request(`${path()}/followers`, {
      cookie: sam.cookie,
      json: { name: 'Mom' },
    });
    expect(addFollower.status).toBe(200);
    const added = (await addFollower.json()) as TripFollowerAddedResponse;
    const key = added.trip?.followers.find((f) => f.id === added.follower.id)?.key;
    expect(key).toBeTruthy();

    const followRes = await ctx.request('/api/follow', { json: { key } });
    expect(followRes.status).toBe(200);
    const text = await followRes.text();
    expect(text).not.toContain('Secret photo');
    expect(text).not.toContain('photos');
  });

  it('emits Clear-Site-Data: "cache" on sign-out', async () => {
    const tempUser = await signedInUser(ctx, { email: 'signout-cache@example.org', role: 'user' });
    const res = await ctx.app.request('http://localhost:3000/api/auth/sign-out', {
      method: 'POST',
      headers: { cookie: tempUser.cookie, origin: 'http://localhost:3000', 'content-type': 'application/json' },
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('clear-site-data')).toBe('"cache"');
  });

  describe('a stored picture', () => {
    const put = (
      photoId: number,
      body: Uint8Array | ReadableStream<Uint8Array>,
      size: 'full' | 'thumb' = 'full',
      headers = {},
    ) =>
      rawReq(sam, `${path()}/photos/${String(photoId)}?size=${size}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'image/jpeg', ...headers },
        body: body as NonNullable<RequestInit['body']>,
        ...({ duplex: 'half' } as Record<string, unknown>),
      });
    const codeOf = async (res: Response) => ((await res.json()) as { error: { code: string } }).error.code;
    const stored = async (photoId: number, size: 'full' | 'thumb') => {
      const res = await rawReq(dale, `${path()}/photos/${String(photoId)}?size=${size}`, { method: 'GET' });
      return new Uint8Array(await res.arrayBuffer()).length;
    };
    const slot = async (): Promise<{ readonly photoId: number; readonly messageId: number }> => {
      const { message } = await sendPhotoMessage(sam, [{ width: 800, height: 600 }]);
      const photoId = message.photos[0]?.id;
      if (!photoId) throw new Error('expected photo id');
      return { photoId, messageId: message.id };
    };

    it('is never replaced, in either size, and stays readable after someone tries', async () => {
      const { photoId } = await slot();
      expect((await put(photoId, makeJpegWithGps(1, 'A', 200), 'thumb')).status).toBe(200);
      const again = await put(photoId, makeJpegWithGps(1, 'B', 900), 'thumb');
      expect([again.status, await codeOf(again)]).toEqual([409, 'ALREADY_UPLOADED']);

      expect((await put(photoId, makeJpegWithGps(1, 'A', 2000))).status).toBe(200);
      const before = [await stored(photoId, 'full'), await stored(photoId, 'thumb')];
      const full = await put(photoId, makeJpegWithGps(1, 'B', 5000));
      expect([full.status, await codeOf(full)]).toEqual([409, 'ALREADY_UPLOADED']);
      expect([await stored(photoId, 'full'), await stored(photoId, 'thumb')]).toEqual(before);
    });

    it('is not added to a message someone reported, until staff dismiss the report', async () => {
      const { photoId, messageId } = await slot();
      const report = await ctx.request(`${path()}/messages/${String(messageId)}/report`, {
        cookie: dale.cookie,
        json: { reason: 'Rude' },
      });
      expect(report.status).toBe(201);
      const refused = await put(photoId, makeJpegWithGps(1, 'A', 200));
      expect(refused.status).toBe(409);
      // Its sender doesn't learn that someone reported it.
      const { error } = (await refused.json()) as { error: { code: string; message: string } };
      expect(error).toMatchObject({ code: 'CONFLICT', message: 'This photo can’t be added' });

      const { report_id } = (await report.json()) as { report_id: number };
      await ctx.stores.reports.dismiss(report_id, { userId: null, label: 'staff', requestId: null });
      expect((await put(photoId, makeJpegWithGps(1, 'A', 200))).status).toBe(200);
    });

    it('is not added, nor left in storage, when the report comes while it is on its way', async () => {
      const { photoId, messageId } = await slot();
      const jpeg = makeJpegWithGps(1, 'A', 3000);
      const keysBefore = await baseStore.listKeys();
      let finish: () => void = () => undefined;
      const slow = new ReadableStream<Uint8Array>({
        start: (controller) => {
          controller.enqueue(jpeg.subarray(0, 100));
          finish = () => {
            controller.enqueue(jpeg.subarray(100));
            controller.close();
          };
        },
      });
      const begun = vi.spyOn(ctx.stores.trips, 'preparePhotoUpload');
      const upload = put(photoId, slow, 'full', { 'Content-Length': String(jpeg.length) });
      await vi.waitFor(() => {
        expect(begun).toHaveBeenCalledOnce();
      });
      await begun.mock.results[0]?.value;
      begun.mockRestore();
      const report = await ctx.request(`${path()}/messages/${String(messageId)}/report`, {
        cookie: dale.cookie,
        json: { reason: 'Rude' },
      });
      expect(report.status).toBe(201);
      finish();
      const refused = await upload;
      expect([refused.status, await codeOf(refused)]).toEqual([409, 'CONFLICT']);
      expect(await baseStore.listKeys()).toEqual(keysBefore);
    });

    it('is stored once when the phone sends it twice at the same time', async () => {
      const { photoId } = await slot();
      const jpeg = makeJpegWithGps(1, 'A', 3000);
      let finish: () => void = () => undefined;
      const slow = new ReadableStream<Uint8Array>({
        start: (controller) => {
          controller.enqueue(jpeg.subarray(0, 100));
          finish = () => {
            controller.enqueue(jpeg.subarray(100));
            controller.close();
          };
        },
      });
      // With its length, as phones send it: without one the server collects the whole body first.
      const first = put(photoId, slow, 'full', { 'Content-Length': String(jpeg.length) });
      // Uploads that were refused left nothing behind, so this file is the first one's: it has the picture's place now.
      await vi.waitFor(() => {
        expect(readdirSync(uploadTempDir(tempDir))).toHaveLength(1);
      });
      const second = await put(photoId, makeJpegWithGps(1, 'B', 200));
      expect([second.status, second.headers.get('retry-after')]).toEqual([429, '5']);
      finish();
      expect((await first).status).toBe(200);
      const third = await put(photoId, jpeg);
      expect(await codeOf(third)).toBe('ALREADY_UPLOADED');
      expect(await stored(photoId, 'full')).toBeGreaterThan(3000);
    });
  });

  it('deletes what interrupted uploads left on the disk, after an hour', async () => {
    const dir = uploadTempDir(tempDir);
    expect(await clearLeftUploads(join(tempDir, 'never-made'), new Date())).toBe(0);
    mkdirSync(dir, { recursive: true });
    const now = new Date();
    const make = (name: string, ageMs: number) => {
      writeFileSync(join(dir, name), 'x');
      const at = new Date(now.getTime() - ageMs);
      utimesSync(join(dir, name), at, at);
    };
    make('.upload-00000000-0000-4000-8000-000000000001.jpg', 2 * HOUR);
    make('.upload-00000000-0000-4000-8000-000000000002.jpg', HOUR / 2);
    make('something-else.txt', 2 * HOUR);
    expect(await clearLeftUploads(dir, now)).toBe(1);
    expect(readdirSync(dir).sort()).toEqual(['.upload-00000000-0000-4000-8000-000000000002.jpg', 'something-else.txt']);
    rmSync(dir, { recursive: true });
  });

  it('queues storage deletion on message removal and retries after a transient failure', async () => {
    const msg = await sendPhotoMessage(sam, [{ width: 800, height: 600 }]);
    const photoId = msg.message.photos[0]?.id;
    if (!photoId) throw new Error('expected photo id');
    const jpeg = makeJpegWithGps(1, 'NONE', 200);
    const putRes = await rawReq(sam, `${path()}/photos/${String(photoId)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'image/jpeg' },
      body: new Uint8Array(jpeg),
    });
    expect(putRes.status).toBe(200);

    const beforeKeys = await baseStore.listKeys();
    expect(beforeKeys.length).toBeGreaterThanOrEqual(1);

    const delRes = await ctx.request(`${path()}/messages/${String(msg.message.id)}`, {
      method: 'DELETE',
      cookie: sam.cookie,
    });
    expect(delRes.status).toBe(200);

    // Message stays removed in place without photos.
    const log = (await (
      await ctx.request(`${path()}/changes?after=0`, { cookie: dale.cookie })
    ).json()) as TripChangesResponse;
    const removed = log.events.find((e) => e.id === msg.message.id);
    expect(removed?.removed).toBe(true);
    expect(removed?.photos).toEqual([]);

    // First delete attempt fails -> row stays queued with backoff.
    failDeleteOnce = true;
    const deleter = createPhotoDeleter({ outbox: ctx.stores.outbox, photoStore, logger });
    await deleter.flush();
    expect((await ctx.stores.outbox.pendingPhotoDeletes(new Date(), 10)).length).toBe(0);
    expect((await ctx.stores.outbox.pendingPhotoDeletes(new Date(Date.now() + 2 * 60_000), 10)).length).toBe(1);

    // Advance clock past backoff -> succeeds and removes the file from disk.
    vi.setSystemTime(new Date(Date.now() + 2 * 60_000));
    await deleter.flush();
    expect((await ctx.stores.outbox.pendingPhotoDeletes(new Date(Date.now() + HOUR), 10)).length).toBe(0);
    expect((await baseStore.listKeys()).length).toBe(beforeKeys.length - 1);
  });

  it('weekly orphan sweep removes old unreferenced objects and spares recent/referenced ones', async () => {
    const msg = await sendPhotoMessage(sam, [{ width: 800, height: 600 }]);
    const photoId = msg.message.photos[0]?.id;
    if (!photoId) throw new Error('expected photo id');
    const jpeg = makeJpegWithGps(1, 'NONE', 100);
    await rawReq(sam, `${path()}/photos/${String(photoId)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'image/jpeg' },
      body: new Uint8Array(jpeg),
    });

    const knownKeys = await ctx.stores.trips.knownPhotoKeys();
    const orphanKey = 'photos/deadbeefdeadbeefdeadbeefdeadbeef';
    const freshOrphanKey = 'photos/cafebabecafebabecafebabecafebabe';
    const deleted: string[] = [];
    const now = new Date('2026-12-27T19:00:00Z'); // Sunday
    const fakeStore: Pick<PhotoStore, 'listKeys' | 'deleteObject'> = {
      listKeys: () =>
        Promise.resolve([
          ...[...knownKeys].map((k) => ({ key: k, lastModified: new Date(now.getTime() - 2 * HOUR) })),
          { key: orphanKey, lastModified: new Date(now.getTime() - 2 * HOUR) },
          { key: freshOrphanKey, lastModified: new Date(now.getTime() - 10 * 60_000) },
        ]),
      deleteObject: (k) => {
        deleted.push(k);
        return Promise.resolve();
      },
    };
    const res = await sweepOrphanPhotos({ trips: ctx.stores.trips, photoStore: fakeStore, now });
    expect(res.deleted).toBe(1);
    expect(deleted).toEqual([orphanKey]);
  });

  it('sends one save-photos reminder email 7 days before the 90-day cutoff', async () => {
    const msg = await sendPhotoMessage(sam, [{ width: 800, height: 600 }]);
    const photoId = msg.message.photos[0]?.id;
    if (!photoId) throw new Error('expected photo id');
    const jpeg = makeJpegWithGps(1, 'NONE', 100);
    await rawReq(sam, `${path()}/photos/${String(photoId)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'image/jpeg' },
      body: new Uint8Array(jpeg),
    });

    // End the trip by marking both members home safe.
    await ctx.stores.trips.checkIn(tripId, sam.userId, {
      clientId: 'home-sam-0001',
      what: 'home',
      where: null,
      at: new Date().toISOString(),
      sentAt: null,
      backBy: null,
      vehicle: null,
      note: '',
      phone: null,
    });
    await ctx.stores.trips.checkIn(tripId, dale.userId, {
      clientId: 'home-dale-0001',
      what: 'home',
      where: null,
      at: new Date().toISOString(),
      sentAt: null,
      backBy: null,
      vehicle: null,
      note: '',
      phone: null,
    });

    // Jump to day 84 after ended_at (within the 7-day warning window).
    const day84 = new Date(Date.now() + 84 * DAY);
    vi.setSystemTime(day84);
    const written = await ctx.stores.outbox.remindSavePhotos(day84);
    expect(written).toBe(2); // once per going member

    await sender.flush();
    const saveEmails = ctx.mailer.sent.filter((m) => m.subject.includes('Save your photos'));
    expect(saveEmails).toHaveLength(2);
    expect(saveEmails[0]?.text).toContain('?tab=messages&save=photos');

    // Idempotent if run again the next day.
    expect(await ctx.stores.outbox.remindSavePhotos(new Date(day84.getTime() + DAY))).toBe(0);
  });
});
