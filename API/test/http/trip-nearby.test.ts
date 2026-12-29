/**
 * Integration tests for Stage 4 ("Have you seen Sam?" nearby asks) and every Dec 23 safeguard:
 * - Defaults: `allow_nearby_asks` and `receive_nearby_asks` are both false by default.
 * - Guards: requires >= 2 going trip members (no solo), account >= 7 days old, own phone place in area,
 *   explicit opt-in on both sides, 1 ask per person per 24h, max 3 alerts/day per recipient, `NEARBY_ASKS=off` kill switch.
 * - Radius cap (Dec 23): when last check-in is NOT on public land, other trips with pins <= 10 miles match and
 *   trips > 10 miles away DO NOT match (NO county-wide fallback!).
 * - Zero PII leakage: recipient GET /api/nearby/:askId returns first name, general area, overdue time, and redacted
 *   vehicle/tag tail only — never last name, phone, full tag, trip name, other members, or exact coordinates.
 * - Sightings never end an alarm: answering `person` or `vehicle` creates a `sighting` row in `trip_events` and
 *   enqueues `sighting` notices, while `trip_due.step` stays `DUE_STEP.told`.
 * - Reporting & Stop: `POST /api/nearby/:askId/report` emails the owner with a signed `/t/stop-ask#<key>` link;
 *   `POST /api/nearby/stop` closes the ask and queues `nearby_clear` to the exact `nearby_recipients` list.
 * - What is refused: a preview for someone who can't be asked about names no area, vehicle or count; one ask for each time
 *   someone is overdue, however long ago and also after a stop; no answer to a closed ask; a repeated report saves nothing
 *   and emails nobody.
 * - Staff read a reported ask without the trip, the vehicle or a coordinate, and close the report.
 * - Auto-ask: `stores.nearby.runDueAsks` fires at `told_at + 21h` (24h overdue total) when opted in and enabled.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  AdminNearbyReportsResponse,
  AdminReportCountResponse,
  MyProfileResponse,
  NearbyAnswerResponse,
  NearbyAskCreateResponse,
  NearbyAskPreviewDto,
  NearbyAskResponse,
  NearbyStopResponse,
  TripCheckInResponse,
  TripDto,
  TripResponse,
} from '../../src/http/rpc.js';
import { openDatabase } from '../../src/infra/db/index.js';
import { openSqlite } from '../../src/infra/db/sqlite/client.js';
import {
  nearbyAskReports,
  nearbyAsks,
  nearbyRecipients,
  outbox,
  tripDue,
  tripEvents,
  user,
} from '../../src/infra/db/sqlite/schema.js';
import { DUE_STEP } from '../../src/domain/trip-due.js';
import { AUTO_ASK_AFTER_TOLD_MS } from '../../src/domain/nearby.js';
import { NOTICE_HOLD_MS } from '../../src/domain/trip-notices.js';
import { authApp, signedInUser, type AuthApp } from '../helpers/auth.js';

type Person = Awaited<ReturnType<typeof signedInUser>>;

const BASE_TIME = new Date('2026-12-27T18:00:00.000Z');
const EIGHT_DAYS_AGO = new Date(BASE_TIME.getTime() - 8 * 24 * 60 * 60_000);
const TWO_DAYS_AGO = new Date(BASE_TIME.getTime() - 2 * 24 * 60 * 60_000);

describe('nearby asks ("Have you seen Sam?")', () => {
  let tempDir: string;
  let dbFile: string;
  let ctx: AuthApp;
  let sam: Person;
  let dale: Person;
  let willNear: Person;
  let farHunter: Person;
  let optedOutHunter: Person;
  let newUser: Person;
  let friendA: Person;
  let friendB: Person;
  let admin: Person;
  let soloTripId = 0;
  let groupTripId = 0;
  let nearTripId = 0;
  let farTripId = 0;

  const setUserMeta = (userId: string, name: string, when: Date): void => {
    const conn = openSqlite(dbFile);
    try {
      conn.db.update(user).set({ name, createdAt: when }).where(eq(user.id, userId)).run();
    } finally {
      conn.close();
    }
  };

  const makeFriends = async (a: Person, b: Person): Promise<void> => {
    await ctx.stores.friends.request(a.userId, b.userId);
    await ctx.stores.friends.accept(b.userId, a.userId);
  };

  const createTrip = async (
    maker: Person,
    name: string,
    invite: Person[],
    pinSpot?: { lat: number; lon: number },
  ): Promise<number> => {
    const res = await ctx.request('/api/trips', {
      cookie: maker.cookie,
      json: { name, from: '2026-12-26', to: '2026-12-29', hunts: [], invite: invite.map((p) => p.userId) },
    });
    expect(res.status).toBe(200);
    const id = ((await res.json()) as TripResponse).trip?.id ?? 0;
    for (const guest of invite) {
      const joinRes = await ctx.request(`/api/trips/${String(id)}/me`, {
        method: 'PUT',
        cookie: guest.cookie,
        json: { status: 'going' },
      });
      expect(joinRes.status).toBe(200);
    }
    if (pinSpot) {
      const pinRes = await ctx.request(`/api/trips/${String(id)}/items`, {
        cookie: maker.cookie,
        json: { kind: 'tent', spot: pinSpot, name: 'Camp', audience: 'everyone' },
      });
      expect(pinRes.status).toBe(200);
    }
    return id;
  };

  const setProfileOptIn = async (who: Person, allow: boolean, receive: boolean): Promise<MyProfileResponse> => {
    const res = await ctx.request('/api/me/profile', {
      method: 'PUT',
      cookie: who.cookie,
      json: {
        phone: null,
        findable_by_name: false,
        share_marks: true,
        email_notices: true,
        allow_nearby_asks: allow,
        receive_nearby_asks: receive,
      },
    });
    expect(res.status).toBe(200);
    return (await res.json()) as MyProfileResponse;
  };

  const makeOverdueWithOwnPhone = async (tripId: number, person: Person, lat: number, lon: number): Promise<void> => {
    // Check in leaving with own phone location and back_by in the past.
    const backBy = new Date(BASE_TIME.getTime() - 4 * 60 * 60_000).toISOString();
    const ci = await ctx.request(`/api/trips/${String(tripId)}/check-ins`, {
      cookie: person.cookie,
      json: {
        client_id: `ci-${String(tripId)}-${person.userId.slice(0, 6)}`,
        what: 'leaving',
        where: { words: 'Trailhead' },
        at: new Date(BASE_TIME.getTime() - 6 * 60 * 60_000).toISOString(),
        back_by: backBy,
        phone: { lat, lon, accuracy_m: 15, at: new Date(BASE_TIME.getTime() - 6 * 60 * 60_000).toISOString() },
      },
    });
    expect(ci.status).toBe(200);
    // Advance trip_due row directly to step=told (3h overdue)
    const conn = openSqlite(dbFile);
    try {
      const toldAt = new Date(BASE_TIME.getTime() - 1 * 60 * 60_000).toISOString();
      conn.db
        .update(tripDue)
        .set({
          step: DUE_STEP.told,
          nextAt: null,
          askedAt: new Date(BASE_TIME.getTime() - 4 * 60 * 60_000).toISOString(),
          overdueAt: new Date(BASE_TIME.getTime() - 3 * 60 * 60_000).toISOString(),
          toldAt,
        })
        .where(and(eq(tripDue.tripId, tripId), eq(tripDue.userId, person.userId)))
        .run();
    } finally {
      conn.close();
    }
  };

  beforeAll(async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(BASE_TIME);
    tempDir = mkdtempSync(join(tmpdir(), 'ga-hunts-nearby-'));
    dbFile = join(tempDir, 'test.db');
    ctx = authApp({ NEARBY_ASKS: 'on' }, {}, openDatabase(`sqlite:${dbFile}`));

    sam = await signedInUser(ctx, { email: 'sam.mercer@example.com' });
    dale = await signedInUser(ctx, { email: 'dale.reed@example.com' });
    willNear = await signedInUser(ctx, { email: 'will.near@example.com' });
    farHunter = await signedInUser(ctx, { email: 'far.hunter@example.com' });
    // Advance past Better Auth's 5 req / 15 min /reset-password limit before creating the next 4 users.
    vi.setSystemTime(new Date(BASE_TIME.getTime() + 16 * 60_000));
    optedOutHunter = await signedInUser(ctx, { email: 'optout@example.com' });
    newUser = await signedInUser(ctx, { email: 'brandnew@example.com' });
    friendA = await signedInUser(ctx, { email: 'frienda@example.com' });
    friendB = await signedInUser(ctx, { email: 'friendb@example.com' });
    vi.setSystemTime(new Date(BASE_TIME.getTime() + 32 * 60_000));
    admin = await signedInUser(ctx, { email: 'staff@example.com', totp: true });
    vi.setSystemTime(BASE_TIME);

    setUserMeta(sam.userId, 'Sam Mercer', EIGHT_DAYS_AGO);
    setUserMeta(dale.userId, 'Dale Reed', EIGHT_DAYS_AGO);
    setUserMeta(willNear.userId, 'Will Near', EIGHT_DAYS_AGO);
    setUserMeta(farHunter.userId, 'Far Hunter', EIGHT_DAYS_AGO);
    setUserMeta(optedOutHunter.userId, 'Opted Out', EIGHT_DAYS_AGO);
    setUserMeta(friendA.userId, 'Friend Alpha', EIGHT_DAYS_AGO);
    setUserMeta(friendB.userId, 'Friend Beta', EIGHT_DAYS_AGO);
    setUserMeta(newUser.userId, 'Brand New', TWO_DAYS_AGO);

    await makeFriends(sam, dale);
    await makeFriends(newUser, friendA);
    await makeFriends(friendA, friendB);

    // Defaults must be false for everyone.
    const defaultProfile = await ctx.request('/api/me/profile', { cookie: sam.cookie });
    const dp = (await defaultProfile.json()) as MyProfileResponse;
    expect(dp.allow_nearby_asks).toBe(false);
    expect(dp.receive_nearby_asks).toBe(false);

    // Opt-in for receiving: willNear and farHunter opt in; optedOutHunter stays false.
    await setProfileOptIn(willNear, false, true);
    await setProfileOptIn(farHunter, false, true);
    await setProfileOptIn(sam, true, false);
    await setProfileOptIn(newUser, true, false);

    // Save contact details for Sam (phone + full tag should NEVER leak).
    await ctx.request('/api/trips', {
      cookie: sam.cookie,
      json: { name: 'Dummy', from: '2026-12-26', to: '2026-12-27', hunts: [] },
    });

    // Create solo trip for Sam (must be rejected by Dec 23 safeguard).
    soloTripId = await createTrip(sam, 'Sam Secret Solo Trip', []);
    // Create 2-member trip for Sam & Dale.
    groupTripId = await createTrip(sam, 'Sam Secret Group Trip', [dale]);
    await ctx.request(`/api/trips/${String(groupTripId)}/me`, {
      method: 'PUT',
      cookie: sam.cookie,
      json: { status: 'going', phone: '(404) 555-9999', vehicle: 'White Ford F-150', tag: 'GA-77889' },
    });

    // Nearby trip (~4 miles north of Sam's pin at 33.500, -83.500 — NO public land!)
    nearTripId = await createTrip(willNear, 'Will Nearby Camp', [], { lat: 33.56, lon: -83.5 });
    // Far trip (~18 miles north of Sam's pin — outside 10-mile radius cap!)
    farTripId = await createTrip(farHunter, 'Far Camp', [], { lat: 33.76, lon: -83.5 });
    // Opted-out trip at the exact same spot
    await createTrip(optedOutHunter, 'Opted Out Camp', [], { lat: 33.501, lon: -83.5 });

    // Overdue phone place for Sam (NOT on public land).
    await makeOverdueWithOwnPhone(soloTripId, sam, 33.5, -83.5);
    await makeOverdueWithOwnPhone(groupTripId, sam, 33.5, -83.5);
  });

  /** What a preview says about someone who can't be asked about: why, and nothing that hints at where they are. */
  const nothingBut = (code: string, firstName: string) => ({
    eligible: false,
    reason: expect.any(String) as string,
    code,
    first_name: firstName,
    area_label: '',
    overdue_since: null,
    vehicle_line: '',
    other_groups: 0,
    hunters: 0,
    recipient_count: 0,
    existing_ask_id: null,
  });

  const previewOf = async (who: Person, tripId: number, about: Person): Promise<NearbyAskPreviewDto> => {
    const res = await ctx.request(`/api/trips/${String(tripId)}/people/${about.userId}/ask`, { cookie: who.cookie });
    expect(res.status).toBe(200);
    return (await res.json()) as NearbyAskPreviewDto;
  };

  const setDue = (tripId: number, userId: string, change: Partial<typeof tripDue.$inferInsert>): void => {
    const conn = openSqlite(dbFile);
    try {
      conn.db
        .update(tripDue)
        .set(change)
        .where(and(eq(tripDue.tripId, tripId), eq(tripDue.userId, userId)))
        .run();
    } finally {
      conn.close();
    }
  };

  beforeEach(() => {
    ctx.mailer.sent.length = 0;
  });

  afterAll(async () => {
    vi.useRealTimers();
    await ctx.stores.close();
    rmSync(tempDir, { recursive: true, force: true });
  });

  it('rejects solo trips (Dec 23 safeguard: >= 2 going members required)', async () => {
    const res = await ctx.stores.nearby
      .preview(soloTripId, sam.userId, { kind: 'member', userId: sam.userId }, { enabled: true, now: BASE_TIME })
      .catch((err: unknown) => err);
    // Sam cannot ask about herself either.
    expect(res).toBeInstanceOf(Error);

    // Add friendB to check solo eligibility directly via `runDueAsks` with a 24h-overdue solo trip:
    const conn = openSqlite(dbFile);
    try {
      conn.db
        .update(tripDue)
        .set({ toldAt: new Date(BASE_TIME.getTime() - AUTO_ASK_AFTER_TOLD_MS - 60_000).toISOString() })
        .where(and(eq(tripDue.tripId, soloTripId), eq(tripDue.userId, sam.userId)))
        .run();
    } finally {
      conn.close();
    }
    const created = await ctx.stores.nearby.runDueAsks(BASE_TIME, { enabled: true });
    expect(created.filter((c) => c.tripId === soloTripId)).toHaveLength(0);
  });

  it('rejects accounts younger than 7 days and missing opt-in', async () => {
    const youngTrip = await createTrip(newUser, 'Young Trip', [friendA]);
    await makeOverdueWithOwnPhone(youngTrip, newUser, 33.5, -83.5);
    expect(await previewOf(friendA, youngTrip, newUser)).toEqual(nothingBut('ACCOUNT_TOO_NEW', 'Brand'));

    // Opt out Sam temporarily to test NOT_OPTED_IN.
    await setProfileOptIn(sam, false, false);
    expect(await previewOf(dale, groupTripId, sam)).toEqual(nothingBut('NOT_OPTED_IN', 'Sam'));
    await setProfileOptIn(sam, true, false);
  });

  it('tells nothing about someone who isn’t overdue yet', async () => {
    setDue(groupTripId, sam.userId, { step: DUE_STEP.overdue });
    expect(await previewOf(dale, groupTripId, sam)).toEqual(nothingBut('NOT_OVERDUE', 'Sam'));
    const send = await ctx.request(`/api/trips/${String(groupTripId)}/people/${sam.userId}/ask`, {
      method: 'POST',
      cookie: dale.cookie,
    });
    expect(send.status).toBe(409);
    setDue(groupTripId, sam.userId, { step: DUE_STEP.told });
  });

  it('enforces the 10-mile cap (no county-wide fallback), hides PII, sends owner stop email, records sighting without ending alarm, handles report & stop', async () => {
    expect(nearTripId).toBeGreaterThan(0);
    expect(farTripId).toBeGreaterThan(0);

    // 1. Preview shows ONLY willNear (4 miles away, opted in) — NOT farHunter (18 miles), NOT optedOutHunter.
    const prevRes = await ctx.request(`/api/trips/${String(groupTripId)}/people/${sam.userId}/ask`, {
      cookie: dale.cookie,
    });
    expect(prevRes.status).toBe(200);
    const preview = (await prevRes.json()) as NearbyAskPreviewDto;
    expect(preview.eligible).toBe(true);
    expect(preview.recipient_count).toBe(1);
    expect(preview.other_groups).toBe(1);
    expect(preview.vehicle_line).toBe('White Ford F-150, tag ending 889');
    expect(preview.vehicle_line).not.toContain('77889');

    // 2. Send ask.
    const askRes = await ctx.request(`/api/trips/${String(groupTripId)}/people/${sam.userId}/ask`, {
      method: 'POST',
      cookie: dale.cookie,
    });
    expect(askRes.status).toBe(200);
    const created = (await askRes.json()) as NearbyAskCreateResponse;
    expect(created.recipient_count).toBe(1);

    // Owner (Sam) got an email with a signed `/t/stop-ask#<key>` link.
    const ownerMail = ctx.mailer.sent.find((m) => m.to === sam.email);
    expect(ownerMail).toBeDefined();
    const stopMatch = /\/t\/stop-ask#([A-Za-z0-9._-]+)/.exec(ownerMail?.text ?? '');
    expect(stopMatch?.[1]).toBeTruthy();
    const stopKey = stopMatch?.[1] ?? '';

    // 3. 24h cooldown blocks a second ask immediately.
    const secondRes = await ctx.request(`/api/trips/${String(groupTripId)}/people/${sam.userId}/ask`, {
      method: 'POST',
      cookie: dale.cookie,
    });
    expect(secondRes.status).toBe(409);

    // 4. Far hunter and opted-out hunter get 404.
    expect((await ctx.request(`/api/nearby/${String(created.ask_id)}`, { cookie: farHunter.cookie })).status).toBe(404);
    expect((await ctx.request(`/api/nearby/${String(created.ask_id)}`, { cookie: optedOutHunter.cookie })).status).toBe(
      404,
    );

    // 5. Will sees minimal info ONLY (no last name, phone, full tag, trip name, other members, or coords).
    const viewRes = await ctx.request(`/api/nearby/${String(created.ask_id)}`, { cookie: willNear.cookie });
    expect(viewRes.status).toBe(200);
    const viewBody = (await viewRes.json()) as NearbyAskResponse;
    const raw = JSON.stringify(viewBody);
    expect(viewBody.ask.first_name).toBe('Sam');
    expect(raw).not.toContain('Mercer');
    expect(raw).not.toContain('555-9999');
    expect(raw).not.toContain('77889');
    expect(raw).not.toContain('Secret Group Trip');
    expect(raw).not.toContain('Dale');
    expect(raw).not.toContain('33.5');

    // 6. Will answers with a sighting -> trip_events sighting + sighting outbox notice, alarm STILL ACTIVE!
    const ansRes = await ctx.request(`/api/nearby/${String(created.ask_id)}`, {
      method: 'POST',
      cookie: willNear.cookie,
      json: { saw: 'vehicle', place_words: 'Gate 4', note: 'Parked near north ditch' },
    });
    expect(ansRes.status).toBe(200);
    const ans = (await ansRes.json()) as NearbyAnswerResponse;
    expect(ans.saved).toBe(true);
    expect(ans.ask.my_answer?.saw).toBe('vehicle');

    const conn = openSqlite(dbFile);
    try {
      const dueRow = conn.db
        .select()
        .from(tripDue)
        .where(and(eq(tripDue.tripId, groupTripId), eq(tripDue.userId, sam.userId)))
        .get();
      expect(dueRow?.step).toBe(DUE_STEP.told);
      const sightingRow = conn.db
        .select()
        .from(tripEvents)
        .where(and(eq(tripEvents.tripId, groupTripId), eq(tripEvents.kind, 'sighting')))
        .get();
      expect(sightingRow).toBeDefined();
      const sightingNotice = conn.db
        .select()
        .from(outbox)
        .where(and(eq(outbox.tripId, groupTripId), eq(outbox.kind, 'sighting')))
        .get();
      expect(sightingNotice).toBeDefined();
      const recipients = conn.db
        .select()
        .from(nearbyRecipients)
        .where(eq(nearbyRecipients.askId, created.ask_id))
        .all();
      expect(recipients.map((r) => r.userId)).toEqual([willNear.userId]);
    } finally {
      conn.close();
    }

    // 7. Dale sees the sighting on the trip's MissingPanel payload.
    const tripRes = await ctx.request(`/api/trips/${String(groupTripId)}`, { cookie: dale.cookie });
    const trip: TripDto | null = ((await tripRes.json()) as TripResponse).trip;
    expect(trip).not.toBeNull();
    const samStatus = trip?.now.find((s) => s.user_id === sam.userId);
    expect(samStatus?.late?.search?.sightings).toHaveLength(1);
    expect(samStatus?.late?.search?.sightings[0]?.place_words).toBe('Gate 4');

    // 8. Will reports the ask -> owner receives report email with stop link.
    ctx.mailer.sent.length = 0;
    const repRes = await ctx.request(`/api/nearby/${String(created.ask_id)}/report`, {
      method: 'POST',
      cookie: willNear.cookie,
      json: { reason: 'Do not recognize this request' },
    });
    expect(repRes.status).toBe(200);
    expect(ctx.mailer.sent.some((m) => m.to === sam.email && m.text.includes('/t/stop-ask#'))).toBe(true);
    // Staff hear that there is a report, not whom it is about or where.
    const staffMail = ctx.mailer.sent.find((m) => m.to === admin.email);
    expect(staffMail?.text).toContain('/admin/reports');
    expect(staffMail?.text).not.toMatch(/Sam|Mercer|County/);

    // The same report again saves nothing and emails nobody, however often it is sent.
    ctx.mailer.sent.length = 0;
    for (let i = 0; i < 3; i++) {
      const again = await ctx.request(`/api/nearby/${String(created.ask_id)}/report`, {
        method: 'POST',
        cookie: willNear.cookie,
        json: { reason: `Again ${String(i)}` },
      });
      expect(again.status).toBe(200);
    }
    expect(ctx.mailer.sent).toHaveLength(0);
    const seen = await ctx.request(`/api/nearby/${String(created.ask_id)}`, { cookie: willNear.cookie });
    expect(((await seen.json()) as NearbyAskResponse).ask.reported).toBe(true);

    // Staff read the report without the trip, the vehicle, the sighting or a coordinate, and close it.
    const listed = await ctx.request('/api/admin/reports/nearby', { cookie: admin.cookie });
    expect(listed.status).toBe(200);
    const { reports } = (await listed.json()) as AdminNearbyReportsResponse;
    expect(reports).toEqual([
      expect.objectContaining({
        status: 'open',
        reason: 'Do not recognize this request',
        requested_by_kind: 'member',
        ask_status: 'open',
        about: expect.objectContaining({ name: 'Sam Mercer' }) as object,
        requested_by: expect.objectContaining({ name: 'Dale Reed' }) as object,
        reporter: expect.objectContaining({ name: 'Will Near' }) as object,
      }),
    ]);
    expect(JSON.stringify(reports)).not.toMatch(/Secret Group Trip|889|F-150|Gate 4|33\.5/);
    const openCount = async (): Promise<number> =>
      (
        (await (
          await ctx.request('/api/admin/reports/count', { cookie: admin.cookie })
        ).json()) as AdminReportCountResponse
      ).open;
    expect(await openCount()).toBe(1);
    const reportPath = `/api/admin/reports/nearby/${String(reports[0]?.id)}/dismiss`;
    expect((await ctx.request('/api/admin/reports/nearby', { cookie: dale.cookie })).status).toBe(403);
    expect((await ctx.request(reportPath, { method: 'POST', cookie: dale.cookie })).status).toBe(403);
    expect((await ctx.request(reportPath, { method: 'POST', cookie: admin.cookie })).status).toBe(200);
    expect((await ctx.request(reportPath, { method: 'POST', cookie: admin.cookie })).status).toBe(409);
    expect(await openCount()).toBe(0);

    // 9. Owner stops the ask via signed link -> ask becomes 'stopped' and queues nearby_clear to exact recipient list.
    const badStop = await ctx.request('/api/nearby/stop', { json: { key: 'invalid-key' } });
    expect(badStop.status).toBe(404);
    const stopRes = await ctx.request('/api/nearby/stop', { json: { key: stopKey } });
    expect(stopRes.status).toBe(200);
    expect((await stopRes.json()) as NearbyStopResponse).toEqual({ stopped: true, already_closed: false });

    const conn2 = openSqlite(dbFile);
    try {
      const askRow = conn2.db.select().from(nearbyAsks).where(eq(nearbyAsks.id, created.ask_id)).get();
      expect(askRow?.status).toBe('stopped');
      const clearRow = conn2.db
        .select()
        .from(outbox)
        .where(and(eq(outbox.tripId, groupTripId), eq(outbox.kind, 'nearby_clear'), eq(outbox.toId, willNear.userId)))
        .get();
      expect(clearRow).toBeDefined();
    } finally {
      conn2.close();
    }
  });

  it('is open again when “home safe” is taken back, and tells the hunters nearby only once it is true', async () => {
    await setProfileOptIn(friendB, true, false);
    const tripId = await createTrip(friendB, 'Undo Trip', [friendA]);
    await makeOverdueWithOwnPhone(tripId, friendB, 33.5, -83.5);
    const ask = async () =>
      ctx.request(`/api/trips/${String(tripId)}/people/${friendB.userId}/ask`, {
        method: 'POST',
        cookie: friendA.cookie,
      });
    const { ask_id: askId } = (await (await ask()).json()) as NearbyAskCreateResponse;

    const heardHome = async (clientId: string): Promise<number> => {
      const res = await ctx.request(`/api/trips/${String(tripId)}/people/${friendB.userId}/heard`, {
        cookie: friendA.cookie,
        json: { client_id: clientId, how: 'home' },
      });
      expect(res.status, await res.clone().text()).toBe(200);
      return ((await res.json()) as TripCheckInResponse).check_in.id;
    };
    const undo = async (eventId: number): Promise<void> => {
      const path = `/api/trips/${String(tripId)}/check-ins/${String(eventId)}`;
      expect((await ctx.request(path, { method: 'DELETE', cookie: friendA.cookie })).status).toBe(200);
    };
    const read = () => {
      const conn = openSqlite(dbFile);
      try {
        return {
          ask: conn.db.select().from(nearbyAsks).where(eq(nearbyAsks.id, askId)).get(),
          clears: conn.db
            .select()
            .from(outbox)
            .where(and(eq(outbox.tripId, tripId), eq(outbox.kind, 'nearby_clear')))
            .all(),
        };
      } finally {
        conn.close();
      }
    };
    const answerAs = (saw: string) =>
      ctx.request(`/api/nearby/${String(askId)}`, {
        method: 'POST',
        cookie: willNear.cookie,
        json: { saw, place_words: 'Gate 2' },
      });

    const mistake = await heardHome('heard-by-mistake');
    const closed = read();
    expect(closed.ask?.status).toBe('cleared');
    expect(closed.clears.length).toBeGreaterThan(0);
    // Nobody hears it while it can still be taken back.
    for (const { createdAt, deliverAfter } of closed.clears) {
      expect(Date.parse(deliverAfter ?? '') - Date.parse(createdAt)).toBe(NOTICE_HOLD_MS);
    }
    expect((await answerAs('person')).status).toBe(409);

    await undo(mistake);
    expect(read()).toMatchObject({ ask: { status: 'open', closedAt: null }, clears: [] });
    expect((await answerAs('person')).status).toBe(200);

    // The real all-clear goes to the same hunters.
    const real = await heardHome('heard-for-real');
    expect(read().ask?.status).toBe('cleared');
    expect(read().clears).toHaveLength(closed.clears.length);
    await undo(real);

    // Stopped by the person it is about: taking back a "home safe" doesn't start it again.
    const nonce = read().ask?.nonce ?? '';
    expect((await ctx.stores.nearby.stop(askId, nonce, new Date()))?.stopped).toBe(true);
    await undo(await heardHome('heard-after-stop'));
    expect(read().ask?.status).toBe('stopped');
    expect(read().clears).toHaveLength(closed.clears.length);
  });

  it('stays stopped when the person it is about stopped it after a mistaken “home safe”, before that was taken back', async () => {
    await setProfileOptIn(dale, true, false);
    const tripId = await createTrip(dale, 'Stop then undo', [sam]);
    // Near Far Hunter only: Will is asked by the next test, and nobody is asked too often.
    await makeOverdueWithOwnPhone(tripId, dale, 33.76, -83.5);
    const asked = await ctx.request(`/api/trips/${String(tripId)}/people/${dale.userId}/ask`, {
      method: 'POST',
      cookie: sam.cookie,
    });
    expect(asked.status, await asked.clone().text()).toBe(200);
    const { ask_id: askId } = (await asked.json()) as NearbyAskCreateResponse;
    const heard = await ctx.request(`/api/trips/${String(tripId)}/people/${dale.userId}/heard`, {
      cookie: sam.cookie,
      json: { client_id: 'heard-then-stop', how: 'home' },
    });
    const { check_in: line } = (await heard.json()) as TripCheckInResponse;

    // The link in their email. It was closed already, the site says, and it notes the wish.
    const nonce = (await ctx.stores.nearby.nonceOf(askId)) ?? '';
    expect(await ctx.stores.nearby.stop(askId, nonce, new Date())).toMatchObject({ stopped: false });
    const undone = await ctx.request(`/api/trips/${String(tripId)}/check-ins/${String(line.id)}`, {
      method: 'DELETE',
      cookie: sam.cookie,
    });
    expect(undone.status).toBe(200);

    const conn = openSqlite(dbFile);
    try {
      expect(conn.db.select().from(nearbyAsks).where(eq(nearbyAsks.id, askId)).get()?.status).toBe('stopped');
      // Those who were asked still hear that it is over.
      const clears = conn.db
        .select()
        .from(outbox)
        .where(and(eq(outbox.tripId, tripId), eq(outbox.kind, 'nearby_clear')))
        .all();
      expect(clears.length).toBeGreaterThan(0);
    } finally {
      conn.close();
    }
    const saw = await ctx.request(`/api/nearby/${String(askId)}`, {
      method: 'POST',
      cookie: farHunter.cookie,
      json: { saw: 'person', place_words: 'Gate 2' },
    });
    expect(saw.status).toBe(409);
  });

  it('respects the NEARBY_ASKS=off kill switch', async () => {
    const offApp = authApp({ NEARBY_ASKS: 'off' }, {}, openDatabase(`sqlite:${dbFile}`));
    try {
      const prev = await offApp.request(`/api/trips/${String(groupTripId)}/people/${sam.userId}/ask`, {
        cookie: dale.cookie,
      });
      expect(prev.status).toBe(200);
      expect((await prev.json()) as NearbyAskPreviewDto).toEqual(nothingBut('DISABLED', 'Sam'));
      const send = await offApp.request(`/api/trips/${String(groupTripId)}/people/${sam.userId}/ask`, {
        method: 'POST',
        cookie: dale.cookie,
      });
      expect(send.status).toBe(403);
      const auto = await offApp.stores.nearby.runDueAsks(BASE_TIME, { enabled: false });
      expect(auto).toEqual([]);
    } finally {
      await offApp.stores.close();
    }
  });

  it('auto-sends at told_at + 21h (24h overdue total) for an eligible opted-in group trip', async () => {
    await setProfileOptIn(friendA, true, false);
    const autoTrip = await createTrip(friendA, 'Auto Ask Trip', [friendB]);
    await makeOverdueWithOwnPhone(autoTrip, friendA, 33.5, -83.5);
    const conn = openSqlite(dbFile);
    try {
      conn.db
        .update(tripDue)
        .set({ toldAt: new Date(BASE_TIME.getTime() - AUTO_ASK_AFTER_TOLD_MS - 60_000).toISOString() })
        .where(and(eq(tripDue.tripId, autoTrip), eq(tripDue.userId, friendA.userId)))
        .run();
    } finally {
      conn.close();
    }
    const created = await ctx.stores.nearby.runDueAsks(BASE_TIME, { enabled: true });
    const match = created.find((c) => c.tripId === autoTrip);
    expect(match).toBeDefined();
    expect(match?.ownerEmail?.isAuto).toBe(true);
    expect(match?.recipientCount).toBe(1);

    // Days later nobody has heard from them. The same people aren't asked again, by the site or by the group.
    const askCount = (): number => {
      const c = openSqlite(dbFile);
      try {
        return c.db.select().from(nearbyAsks).where(eq(nearbyAsks.tripId, autoTrip)).all().length;
      } finally {
        c.close();
      }
    };
    for (const days of [1, 2, 3]) {
      const later = new Date(BASE_TIME.getTime() + days * 24 * 60 * 60_000 + 60_000);
      const again = await ctx.stores.nearby.runDueAsks(later, { enabled: true });
      expect(again.filter((c) => c.tripId === autoTrip)).toEqual([]);
      await expect(
        ctx.stores.nearby.create(
          autoTrip,
          friendA.userId,
          { kind: 'member', userId: friendB.userId },
          { enabled: true, now: later },
        ),
      ).rejects.toThrow('already asked');
    }
    expect(askCount()).toBe(1);

    // Stopped by the person it is about: it takes no sighting, and can't be started again for the same absence.
    const askId = match?.id ?? 0;
    const nonce = match?.ownerEmail?.nonce ?? '';
    expect((await ctx.stores.nearby.stop(askId, nonce, BASE_TIME))?.stopped).toBe(true);
    const answer = await ctx.request(`/api/nearby/${String(askId)}`, {
      method: 'POST',
      cookie: willNear.cookie,
      json: { saw: 'person', place_words: 'Gate 9' },
    });
    expect(answer.status).toBe(409);
    const view = await ctx.request(`/api/nearby/${String(askId)}`, { cookie: willNear.cookie });
    expect(((await view.json()) as NearbyAskResponse).ask.my_answer).toBeNull();
    const conn2 = openSqlite(dbFile);
    try {
      expect(
        conn2.db
          .select()
          .from(tripEvents)
          .where(and(eq(tripEvents.tripId, autoTrip), eq(tripEvents.kind, 'sighting')))
          .all(),
      ).toEqual([]);
      expect(conn2.db.select().from(nearbyAskReports).where(eq(nearbyAskReports.askId, askId)).all()).toEqual([]);
    } finally {
      conn2.close();
    }
    const muchLater = new Date(BASE_TIME.getTime() + 5 * 24 * 60 * 60_000);
    const restarted = await ctx.stores.nearby.runDueAsks(muchLater, { enabled: true });
    expect(restarted.filter((c) => c.tripId === autoTrip)).toEqual([]);
  });
});
