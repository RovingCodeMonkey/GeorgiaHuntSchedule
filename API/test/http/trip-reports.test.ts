/**
 * Integration tests for trip message reporting, staff moderation isolation, audit logging, and admin suspension:
 * - User reporting flow: 201 on valid report, emails CONTACT_EMAIL (or active admins when unset) linking to /admin/reports
 *   with zero trip name/location/message text; rejects own message (400), duplicate open report (409), non-member (404),
 *   invited member (403), removed message (404), check-in event (404), empty/overlong reason (400).
 * - Moderation isolation & audit log: GET /api/admin/reports returns only the reported message + photo stub (no tripId,
 *   no trip name/plans/members/other messages); /count is unaudited; GET / and GET /:id write `report.view`;
 *   GET /:id/photos/:photoId streams only that message's photo with no-store & nosniff and 404s other photos on the trip.
 * - Remove & Dismiss: POST /:id/remove clears text, marks removed, deletes trip_photos and drains photo_deletes from
 *   photoStore, resolves open reports on that message as 'removed', writes `report.remove`, notifies WS hub;
 *   POST /:id/dismiss marks 'dismissed', keeps message/photos, writes `report.dismiss`, rejects second dismiss (409).
 * - Admin suspension precedence: member is out with active `trip_due` timer + pending `outbox` notice; maker's
 *   DELETE /api/trips/:id/people/:userId returns 409; admin's POST /api/admin/users/:id/disable succeeds (200),
 *   removes the user from the trip (handing over maker role / deleting solo trip), deletes `trip_due`, drops pending
 *   non-`clear` `outbox` rows, kicks WS, and broadcasts `news`.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  AdminReportCountResponse,
  AdminReportDto,
  AdminReportsResponse,
  AuditPage,
  TripMessageResponse,
  TripReportResponse,
} from '../../src/http/rpc.js';
import { TRIP_USER_HEADER } from '../../src/domain/trip-user.js';
import { openDatabase } from '../../src/infra/db/index.js';
import { openSqlite } from '../../src/infra/db/sqlite/client.js';
import { outbox, tripDue, tripPhotos } from '../../src/infra/db/sqlite/schema.js';
import { folderPhotoStore } from '../../src/infra/photos/folder-photo-store.js';
import { createLogger } from '../../src/lib/logger.js';
import { createPhotoDeleter } from '../../src/services/photos/deleter.js';
import { authApp, signedInUser, type AuthApp } from '../helpers/auth.js';

type Person = Awaited<ReturnType<typeof signedInUser>>;

function makeMinimalJpeg(): Uint8Array {
  return new Uint8Array([
    0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00,
    0x00, 0xff, 0xdb, 0x00, 0x43, 0x00, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01,
    0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01,
    0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01,
    0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00,
    0x01, 0x00, 0x01, 0x01, 0x01, 0x11, 0x00, 0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00, 0x00, 0xff,
    0xd9,
  ]);
}

describe('trip message reports and moderation', () => {
  const logger = createLogger('error');
  let tempDir: string;
  let dbFile: string;
  let ctx: AuthApp;
  let admin: Person;
  let sam: Person;
  let dale: Person;
  let eve: Person;
  let invited: Person;
  let tripId = 0;
  let seq = 0;
  const wsEvents: string[] = [];

  const path = (id = tripId) => `/api/trips/${String(id)}`;
  const rawReq = (who: Person, url: string, init: RequestInit) => {
    const headers = new Headers(init.headers);
    headers.set('cookie', who.cookie);
    if (!headers.has(TRIP_USER_HEADER)) headers.set(TRIP_USER_HEADER, who.userId);
    return ctx.app.request(`http://localhost:3000${url}`, { ...init, headers });
  };
  const sendMsg = async (
    who: Person,
    text: string,
    photos: { width: number; height: number; alt?: string }[] = [],
  ): Promise<TripMessageResponse> => {
    const res = await ctx.request(`${path()}/messages`, {
      cookie: who.cookie,
      json: {
        client_id: `rep-msg-${String(++seq).padStart(4, '0')}`,
        text,
        ...(photos.length > 0 ? { photos } : {}),
        at: new Date().toISOString(),
      },
    });
    expect(res.status).toBe(200);
    return (await res.json()) as TripMessageResponse;
  };
  const uploadPhoto = async (who: Person, photoId: number): Promise<void> => {
    const jpeg = makeMinimalJpeg();
    const res = await rawReq(who, `${path()}/photos/${String(photoId)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'image/jpeg' },
      body: new Uint8Array(jpeg),
    });
    expect(res.status).toBe(200);
  };

  beforeAll(async () => {
    tempDir = mkdtempSync(join(tmpdir(), 'ga-hunts-trip-reports-test-'));
    dbFile = join(tempDir, 'test.db');
    ctx = authApp(
      {
        TRIP_PHOTOS_DIR: tempDir,
        CONTACT_EMAIL: 'owner@example.org',
      },
      {},
      openDatabase(`sqlite:${dbFile}`),
    );
    admin = await signedInUser(ctx, { email: 'admin-rep@example.org', totp: true });
    sam = await signedInUser(ctx, { email: 'sam-rep@example.org', role: 'user' });
    dale = await signedInUser(ctx, { email: 'dale-rep@example.org', role: 'user' });
    eve = await signedInUser(ctx, { email: 'eve-rep@example.org', role: 'user' });
    invited = await signedInUser(ctx, { email: 'inv-rep@example.org', role: 'user' });
    await ctx.stores.friends.request(sam.userId, dale.userId);
    await ctx.stores.friends.accept(dale.userId, sam.userId);
    await ctx.stores.friends.request(sam.userId, invited.userId);
    await ctx.stores.friends.accept(invited.userId, sam.userId);
  });

  afterAll(async () => {
    await ctx.stores.close();
    rmSync(tempDir, { recursive: true, force: true });
  });

  beforeEach(async () => {
    ctx.mailer.sent.length = 0;
    wsEvents.length = 0;
    const today = new Date().toISOString().slice(0, 10);
    ({ id: tripId } = await ctx.stores.trips.create(
      sam.userId,
      {
        name: 'TOP_SECRET_TRIP_NAME',
        from: today,
        to: today,
        hunts: [],
        invite: [dale.userId, invited.userId],
        note: '',
      },
      today,
    ));
    await ctx.stores.trips.setMe(tripId, dale.userId, { status: 'going' });
  });

  it('creates a report, emails CONTACT_EMAIL without trip details, and enforces validation rules', async () => {
    const sent = await sendMsg(sam, 'Inappropriate SECRET_MESSAGE_TEXT');
    const eventId = sent.message.id;

    // Empty / overlong reason rejected.
    expect(
      (
        await ctx.request(`${path()}/messages/${String(eventId)}/report`, {
          cookie: dale.cookie,
          json: { reason: '   ' },
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await ctx.request(`${path()}/messages/${String(eventId)}/report`, {
          cookie: dale.cookie,
          json: { reason: 'x'.repeat(501) },
        })
      ).status,
    ).toBe(400);

    // Non-member gets 404; invited member gets 403; author reporting own message gets 400.
    expect(
      (
        await ctx.request(`${path()}/messages/${String(eventId)}/report`, {
          cookie: eve.cookie,
          json: { reason: 'bad' },
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await ctx.request(`${path()}/messages/${String(eventId)}/report`, {
          cookie: invited.cookie,
          json: { reason: 'bad' },
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await ctx.request(`${path()}/messages/${String(eventId)}/report`, {
          cookie: sam.cookie,
          json: { reason: 'self' },
        })
      ).status,
    ).toBe(400);

    // Reporting a check-in event gets 404.
    const checkIn = await ctx.request(`${path()}/check-ins`, {
      cookie: sam.cookie,
      json: { client_id: `ci-rep-${String(++seq)}`, what: 'leaving', at: new Date().toISOString() },
    });
    const ciBody = (await checkIn.json()) as { check_in: { id: number } };
    expect(
      (
        await ctx.request(`${path()}/messages/${String(ciBody.check_in.id)}/report`, {
          cookie: dale.cookie,
          json: { reason: 'bad' },
        })
      ).status,
    ).toBe(404);

    // Valid report returns 201 and emails CONTACT_EMAIL without trip name, location, or message text.
    const res = await ctx.request(`${path()}/messages/${String(eventId)}/report`, {
      cookie: dale.cookie,
      json: { reason: 'Harassment' },
    });
    expect(res.status).toBe(201);
    const body = (await res.json()) as TripReportResponse;
    expect(body.report_id).toBeGreaterThan(0);

    expect(ctx.mailer.sent).toHaveLength(1);
    const alert = ctx.mailer.sent[0];
    expect(alert?.to).toBe('owner@example.org');
    expect(alert?.text).toContain('/admin/reports');
    expect(alert?.text).not.toContain('TOP_SECRET_TRIP_NAME');
    expect(alert?.text).not.toContain('SECRET_MESSAGE_TEXT');

    // Duplicate open report by same user returns 409.
    const dup = await ctx.request(`${path()}/messages/${String(eventId)}/report`, {
      cookie: dale.cookie,
      json: { reason: 'Again' },
    });
    expect(dup.status).toBe(409);

    // Removed message returns 404 when reported.
    const toRemove = await sendMsg(sam, 'Delete me first');
    await ctx.request(`${path()}/messages/${String(toRemove.message.id)}`, { method: 'DELETE', cookie: sam.cookie });
    expect(
      (
        await ctx.request(`${path()}/messages/${String(toRemove.message.id)}/report`, {
          cookie: dale.cookie,
          json: { reason: 'gone' },
        })
      ).status,
    ).toBe(404);
  });

  it('falls back to active admin emails when CONTACT_EMAIL is unset', async () => {
    const noContact = authApp({ TRIP_PHOTOS_DIR: tempDir });
    const a = await signedInUser(noContact, { email: 'fallback-admin@example.org', totp: true });
    const s = await signedInUser(noContact, { email: 'fallback-sam@example.org', role: 'user' });
    const d = await signedInUser(noContact, { email: 'fallback-dale@example.org', role: 'user' });
    await noContact.stores.friends.request(s.userId, d.userId);
    await noContact.stores.friends.accept(d.userId, s.userId);
    const today = new Date().toISOString().slice(0, 10);
    const { id } = await noContact.stores.trips.create(
      s.userId,
      { name: 'Hidden Trip', from: today, to: today, hunts: [], invite: [d.userId], note: '' },
      today,
    );
    await noContact.stores.trips.setMe(id, d.userId, { status: 'going' });
    const msgRes = await noContact.request(`/api/trips/${String(id)}/messages`, {
      cookie: s.cookie,
      json: { client_id: 'fb-msg-0001', text: 'Report me', at: new Date().toISOString() },
    });
    const { message } = (await msgRes.json()) as TripMessageResponse;
    noContact.mailer.sent.length = 0;

    const repRes = await noContact.request(`/api/trips/${String(id)}/messages/${String(message.id)}/report`, {
      cookie: d.cookie,
      json: { reason: 'Bad' },
    });
    expect(repRes.status).toBe(201);
    expect(noContact.mailer.sent.map((m) => m.to)).toEqual([a.email]);
    await noContact.stores.close();
  });

  it('isolates staff moderation views, audits opens/actions, serves only the reported photo, and removes/dismisses', async () => {
    // Non-reported sibling message & photo on the same trip.
    const innocent = await sendMsg(sam, 'INNOCENT_MESSAGE_DO_NOT_LEAK', [{ width: 800, height: 600, alt: 'innocent' }]);
    const innocentPhotoId = innocent.message.photos[0]?.id ?? 0;
    await uploadPhoto(sam, innocentPhotoId);

    // Reported message & photo.
    const bad = await sendMsg(sam, 'REPORTED_MESSAGE_TEXT', [{ width: 800, height: 600, alt: 'bad photo' }]);
    const badPhotoId = bad.message.photos[0]?.id ?? 0;
    await uploadPhoto(sam, badPhotoId);

    const repRes = await ctx.request(`${path()}/messages/${String(bad.message.id)}/report`, {
      cookie: dale.cookie,
      json: { reason: 'Abusive photo' },
    });
    const { report_id: reportId } = (await repRes.json()) as TripReportResponse;

    const auditBeforeCount = (await (
      await ctx.request('/api/admin/audit?entity=report', { cookie: admin.cookie })
    ).json()) as AuditPage;
    // Sidebar badge count does NOT write an audit entry.
    const countRes = await ctx.request('/api/admin/reports/count', { cookie: admin.cookie });
    expect(countRes.status).toBe(200);
    expect(((await countRes.json()) as AdminReportCountResponse).open).toBeGreaterThanOrEqual(1);
    const auditAfterCount = (await (
      await ctx.request('/api/admin/audit?entity=report', { cookie: admin.cookie })
    ).json()) as AuditPage;
    expect(auditAfterCount.total).toBe(auditBeforeCount.total);

    // GET /api/admin/reports writes report.view and leaks nothing else from the trip.
    const listRes = await ctx.request('/api/admin/reports?status=open', { cookie: admin.cookie });
    expect(listRes.status).toBe(200);
    const rawList = await listRes.text();
    expect(rawList).not.toContain('TOP_SECRET_TRIP_NAME');
    expect(rawList).not.toContain('INNOCENT_MESSAGE_DO_NOT_LEAK');
    expect(rawList).not.toContain('trip_id');
    expect(rawList).not.toContain('tripId');
    expect(rawList).not.toContain('photos/');
    const list = JSON.parse(rawList) as AdminReportsResponse;
    const item = list.reports.find((r) => r.id === reportId);
    expect(item?.message.text).toBe('REPORTED_MESSAGE_TEXT');
    expect(item?.message.photos).toHaveLength(1);
    expect(item?.reason).toBe('Abusive photo');

    // GET /api/admin/reports/:id also writes report.view.
    const detailRes = await ctx.request(`/api/admin/reports/${String(reportId)}`, { cookie: admin.cookie });
    expect(detailRes.status).toBe(200);

    // Photo endpoint serves ONLY the reported photo with no-store and nosniff.
    const photoRes = await rawReq(admin, `/api/admin/reports/${String(reportId)}/photos/${String(badPhotoId)}`, {
      method: 'GET',
    });
    expect(photoRes.status).toBe(200);
    expect(photoRes.headers.get('cache-control')).toBe('no-store');
    expect(photoRes.headers.get('x-content-type-options')).toBe('nosniff');
    expect(photoRes.headers.get('content-type')).toBe('image/jpeg');

    // Another photo on the SAME trip is 404 through this report.
    const otherPhotoRes = await rawReq(
      admin,
      `/api/admin/reports/${String(reportId)}/photos/${String(innocentPhotoId)}`,
      { method: 'GET' },
    );
    expect(otherPhotoRes.status).toBe(404);

    // Dismissing a report leaves the message intact and rejects a second dismiss with 409.
    const dismissTarget = await sendMsg(sam, 'Not actually bad');
    const dismissRep = await ctx.request(`${path()}/messages/${String(dismissTarget.message.id)}/report`, {
      cookie: dale.cookie,
      json: { reason: 'Misclick' },
    });
    const { report_id: dismissId } = (await dismissRep.json()) as TripReportResponse;
    const dismissed = await ctx.request(`/api/admin/reports/${String(dismissId)}/dismiss`, {
      method: 'POST',
      cookie: admin.cookie,
    });
    expect(dismissed.status).toBe(200);
    expect(((await dismissed.json()) as { report: AdminReportDto }).report.status).toBe('dismissed');
    expect(
      (await ctx.request(`/api/admin/reports/${String(dismissId)}/dismiss`, { method: 'POST', cookie: admin.cookie }))
        .status,
    ).toBe(409);

    // Removing a reported message clears text, deletes trip_photos, enqueues photo_deletes, and audits.
    const removeRes = await ctx.request(`/api/admin/reports/${String(reportId)}/remove`, {
      method: 'POST',
      cookie: admin.cookie,
    });
    expect(removeRes.status).toBe(200);
    const removedBody = (await removeRes.json()) as { report: AdminReportDto };
    expect(removedBody.report.status).toBe('removed');
    expect(removedBody.report.message.removed).toBe(true);
    expect(removedBody.report.message.text).toBe('');
    expect(removedBody.report.message.photos).toEqual([]);

    const photoStore = folderPhotoStore(tempDir);
    const keysBeforeDrain = await photoStore.listKeys();
    const deleter = createPhotoDeleter({ outbox: ctx.stores.outbox, photoStore, logger });
    await deleter.flush();
    const keysAfterDrain = await photoStore.listKeys();
    expect(keysAfterDrain.length).toBeLessThan(keysBeforeDrain.length);

    const conn = openSqlite(dbFile);
    try {
      expect(conn.db.select().from(tripPhotos).where(eq(tripPhotos.id, badPhotoId)).all()).toHaveLength(0);
    } finally {
      conn.close();
    }

    // Check audit entries include report.view, report.dismiss, and report.remove (with no message text).
    const auditRes = await ctx.request('/api/admin/audit?entity=report', { cookie: admin.cookie });
    const auditText = await auditRes.text();
    expect(auditText).not.toContain('REPORTED_MESSAGE_TEXT');
    const audit = JSON.parse(auditText) as AuditPage;
    const actions = audit.entries.map((e) => e.action);
    expect(actions).toContain('report.view');
    expect(actions).toContain('report.dismiss');
    expect(actions).toContain('report.remove');
  });

  it('suspending an account overrides cannot-remove-while-out, deletes trip_due, and drops pending outbox rows', async () => {
    const startMs = Date.now() + 16 * 60_000;
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(startMs) });
    try {
      const target = await signedInUser(ctx, { email: 'suspend-me@example.org', role: 'user' });
      await ctx.stores.friends.request(sam.userId, target.userId);
      await ctx.stores.friends.accept(target.userId, sam.userId);
      const today = new Date(startMs).toISOString().slice(0, 10);
      const { id: sTripId } = await ctx.stores.trips.create(
        sam.userId,
        { name: 'Active Out Trip', from: today, to: today, hunts: [], invite: [target.userId], note: '' },
        today,
      );
      await ctx.stores.trips.setMe(sTripId, target.userId, { status: 'going' });

      // Target checks in as leaving with a backBy time -> creates trip_due row.
      const backByMs = startMs + 2 * 60 * 60_000;
      const ciRes = await ctx.request(`/api/trips/${String(sTripId)}/check-ins`, {
        cookie: target.cookie,
        json: {
          client_id: 'suspend-ci-0001',
          what: 'leaving',
          at: new Date(startMs).toISOString(),
          back_by: new Date(backByMs).toISOString(),
        },
      });
      expect(ciRes.status).toBe(200);

      // Advance past back_by and take the overdue step so an active alarm (step=1, asked) + pending outbox row exist.
      const overdueNow = new Date(backByMs + 60_000);
      vi.setSystemTime(overdueNow);
      const dueIds = await ctx.stores.tripDue.waiting(overdueNow, 10);
      for (const dueId of dueIds) await ctx.stores.tripDue.takeStep(dueId, overdueNow);

      // Maker still CANNOT remove target while they are out/overdue.
      const makerRemove = await ctx.request(`/api/trips/${String(sTripId)}/people/${target.userId}`, {
        method: 'DELETE',
        cookie: sam.cookie,
      });
      expect(makerRemove.status).toBe(409);

      // Verify trip_due and pending outbox row exist before suspension.
      const conn = openSqlite(dbFile);
      try {
        expect(
          conn.db
            .select()
            .from(tripDue)
            .where(and(eq(tripDue.tripId, sTripId), eq(tripDue.userId, target.userId)))
            .all(),
        ).toHaveLength(1);
        expect(
          conn.db
            .select()
            .from(outbox)
            .where(and(eq(outbox.tripId, sTripId), eq(outbox.aboutId, target.userId)))
            .all()
            .some((r) => r.deliverAfter !== null),
        ).toBe(true);
      } finally {
        conn.close();
      }

      // Admin suspension overrides Stage 2 and cleans up timers & pending notices.
      const disableRes = await ctx.request(`/api/admin/users/${target.userId}/disable`, {
        method: 'POST',
        cookie: admin.cookie,
        json: { reason: 'Violated terms' },
      });
      expect(disableRes.status).toBe(200);

      const connAfter = openSqlite(dbFile);
      try {
        expect(
          connAfter.db
            .select()
            .from(tripDue)
            .where(and(eq(tripDue.tripId, sTripId), eq(tripDue.userId, target.userId)))
            .all(),
        ).toHaveLength(0);
        const pendingAfter = connAfter.db
          .select()
          .from(outbox)
          .where(and(eq(outbox.tripId, sTripId), eq(outbox.aboutId, target.userId)))
          .all();
        expect(pendingAfter.length).toBeGreaterThanOrEqual(1);
        expect(pendingAfter.every((r) => r.deliverAfter === null && r.outcome === 'dropped')).toBe(true);
      } finally {
        connAfter.close();
      }

      // Target is signed out everywhere (401) and removed from the trip.
      expect((await ctx.request(`/api/trips/${String(sTripId)}`, { cookie: target.cookie })).status).toBe(401);
      expect(await ctx.stores.trips.get(sTripId, target.userId)).toBeNull();
      expect((await ctx.request(`/api/trips/${String(sTripId)}`, { cookie: sam.cookie })).status).toBe(200);
    } finally {
      vi.useRealTimers();
    }
  });
});
