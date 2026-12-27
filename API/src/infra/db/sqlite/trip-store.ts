import { and, asc, count, eq, exists, gte, inArray, isNotNull, ne, or, sql } from 'drizzle-orm';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  StaleChangeError,
  ValidationError,
} from '../../../domain/errors.js';
import { daysWithin, huntDays, intersectDays } from '../../../domain/mark-days.js';
import type {
  CheckInInput,
  DueAnswerInput,
  HeardInput,
  MessageInput,
  NewTrip,
  PhonePlace,
  SuspendedTripEffect,
  TripChanges,
  TripItemChange,
  TripItemInput,
  TripLists,
  TripMeChange,
  TripStore,
  TripSummary,
  TripVehicleInput,
  UploadedPhotoItem,
} from '../../../domain/stores.js';
import type { TripEventState } from '../../../domain/trip-events.js';
import type { TripPhotoState } from '../../../domain/photos.js';
import {
  canAddItem,
  canChangeItem,
  canEditTrip,
  canInvite,
  dayCount,
  goingMember,
  isMaker,
  isOutIn,
  MAX_LISTED_PAST_TRIPS,
  MAX_OPEN_TRIPS,
  MAX_TRIP_DAYS,
  MAX_TRIP_ITEMS,
  memberDates,
  type TripState,
} from '../../../domain/trips.js';
import type { SqliteDb } from './client.js';
import { settle, type SqliteTx } from './lookups.js';
import {
  hunts,
  photoDeletes,
  publicLands,
  tripEvents,
  tripFollowers,
  tripItemPeople,
  tripItems,
  tripMembers,
  tripPhotos,
  trips,
  user,
} from './schema.js';
import {
  answerDueTx,
  checkInTx,
  clearPhonePlaces,
  hasBegun,
  heardTx,
  savePhonePlaceTx,
  setVehicleTx,
  undoTx,
} from './trip-check-ins.js';
import { hasAlarm, moveHomeBys } from './trip-due.js';
import { loadTripEvents } from './trip-log.js';
import { markSeenTx, removeMessageTx, sayTx, setLastOnlineTx } from './trip-messages.js';
import {
  deleteUserPhotosTx,
  enqueueTripPhotosTx,
  getPhotoForReadTx,
  listUploadedPhotosDb,
  preparePhotoUploadTx,
} from './trip-photos.js';
import {
  audiencePeople,
  checkPinDays,
  haveHunt,
  huntPlanFor,
  insertHuntItem,
  inviteTx,
  joinHuntItem,
  joinTx,
  lastContact,
  leaveTx,
  markGoing,
  markIn,
  passItemOn,
  peopleIds,
  writeItemDays,
  writePeople,
} from './trip-members.js';
import {
  bumpTripRev,
  goingOrForbidden,
  huntRow,
  itemOf,
  loadTripState,
  missing,
  nowIso,
  onTrip,
} from './trip-state.js';

/** Trips, their people and plans (personal data: no audit entries). The rules are `domain/trips.ts`'s. */
export class SqliteTripStore implements TripStore {
  constructor(private readonly db: SqliteDb) {}

  list(userId: string, today: string): Promise<TripLists> {
    return settle(() => {
      const rows = this.db
        .select({
          id: trips.id,
          name: trips.name,
          from: trips.fromDate,
          to: trips.toDate,
          role: tripMembers.role,
          status: tripMembers.status,
          invitedBy: tripMembers.invitedBy,
        })
        .from(tripMembers)
        .innerJoin(trips, eq(trips.id, tripMembers.tripId))
        .where(and(eq(tripMembers.userId, userId), inArray(tripMembers.status, ['invited', 'going'])))
        .orderBy(asc(trips.fromDate), asc(trips.id))
        .all();
      const ids = rows.map((r) => r.id);
      const people = new Map<number, { id: string; name: string; image: string | null }[]>();
      const inviters = new Map<string, { id: string; name: string; image: string | null }>();
      const waiting = new Map<number, { id: string; name: string; image: string | null }[]>();
      const areas = new Map<number, Set<string>>();
      const huntIds = new Map<number, Set<number>>();
      if (ids.length > 0) {
        for (const p of this.db
          .select({
            tripId: tripMembers.tripId,
            status: tripMembers.status,
            id: user.id,
            name: user.name,
            image: user.image,
          })
          .from(tripMembers)
          .innerJoin(user, eq(user.id, tripMembers.userId))
          .where(and(inArray(tripMembers.tripId, ids), inArray(tripMembers.status, ['going', 'invited'])))
          .orderBy(asc(tripMembers.joinedAt), asc(tripMembers.invitedAt))
          .all()) {
          const list = p.status === 'going' ? people : waiting;
          list.set(p.tripId, [...(list.get(p.tripId) ?? []), { id: p.id, name: p.name, image: p.image }]);
        }
        // Hunts for everyone, and this user's own: never the ones only others are on.
        for (const h of this.db
          .select({ tripId: tripItems.tripId, huntId: tripItems.huntId })
          .from(tripItems)
          .where(
            and(
              inArray(tripItems.tripId, ids),
              isNotNull(tripItems.huntId),
              or(
                eq(tripItems.audience, 'everyone'),
                eq(tripItems.addedBy, userId),
                exists(
                  this.db
                    .select({ one: sql`1` })
                    .from(tripItemPeople)
                    .where(
                      and(
                        eq(tripItemPeople.itemId, tripItems.id),
                        eq(tripItemPeople.userId, userId),
                        eq(tripItemPeople.on, true),
                      ),
                    ),
                ),
              ),
            ),
          )
          .orderBy(asc(tripItems.id))
          .all()) {
          // Once, also when it is there for everyone and for this user.
          if (h.huntId !== null) huntIds.set(h.tripId, (huntIds.get(h.tripId) ?? new Set()).add(h.huntId));
        }
        const inviterIds = [...new Set(rows.flatMap((r) => (r.invitedBy ? [r.invitedBy] : [])))];
        if (inviterIds.length > 0) {
          for (const u of this.db
            .select({ id: user.id, name: user.name, image: user.image })
            .from(user)
            .where(inArray(user.id, inviterIds))
            .all()) {
            inviters.set(u.id, u);
          }
        }
        // Only the plans for everyone name an area here: the list never says where someone goes alone.
        for (const a of this.db
          .select({
            tripId: tripItems.tripId,
            pinLand: publicLands.name,
            huntLand: sql<string | null>`(SELECT pl.name FROM public_lands pl WHERE pl.id = ${hunts.publicLandId})`,
            huntPlace: hunts.locationName,
          })
          .from(tripItems)
          .leftJoin(publicLands, eq(publicLands.id, tripItems.publicLandId))
          .leftJoin(hunts, eq(hunts.id, tripItems.huntId))
          .where(and(inArray(tripItems.tripId, ids), eq(tripItems.audience, 'everyone')))
          .orderBy(asc(tripItems.id))
          .all()) {
          const area = a.huntLand ?? a.huntPlace ?? a.pinLand;
          if (area) areas.set(a.tripId, (areas.get(a.tripId) ?? new Set()).add(area));
        }
      }
      const summary = (r: (typeof rows)[number]): TripSummary => ({
        id: r.id,
        name: r.name,
        from: r.from,
        to: r.to,
        role: r.role,
        status: r.status === 'invited' ? 'invited' : 'going',
        invitedBy: r.status === 'invited' && r.invitedBy ? (inviters.get(r.invitedBy) ?? null) : null,
        areas: [...(areas.get(r.id) ?? [])],
        people: people.get(r.id) ?? [],
        waiting: waiting.get(r.id) ?? [],
        huntIds: [...(huntIds.get(r.id) ?? [])],
      });
      const going = rows.filter((r) => r.status === 'going');
      return {
        now: going.filter((r) => r.from <= today && r.to >= today).map(summary),
        invites: rows.filter((r) => r.status === 'invited' && r.to >= today).map(summary),
        coming: going.filter((r) => r.from > today).map(summary),
        past: going
          .filter((r) => r.to < today)
          .reverse()
          .slice(0, MAX_LISTED_PAST_TRIPS)
          .map(summary),
      };
    });
  }

  create(userId: string, trip: NewTrip, today: string): Promise<{ id: number; invited: string[] }> {
    return settle(() =>
      this.db.transaction((tx) => {
        if (trip.from > trip.to || dayCount(trip.from, trip.to) > MAX_TRIP_DAYS) {
          throw new ValidationError(`A trip can be at most ${String(MAX_TRIP_DAYS)} days`);
        }
        const open =
          tx
            .select({ n: count() })
            .from(trips)
            .where(and(eq(trips.ownerId, userId), gte(trips.toDate, today)))
            .get()?.n ?? 0;
        if (open >= MAX_OPEN_TRIPS) {
          throw new ConflictError(`You can have at most ${String(MAX_OPEN_TRIPS)} trips that haven't ended`);
        }
        const at = nowIso();
        const id = tx
          .insert(trips)
          .values({ ownerId: userId, name: trip.name, fromDate: trip.from, toDate: trip.to, createdAt: at })
          .returning({ id: trips.id })
          .get().id;
        tx.insert(tripMembers)
          .values({
            tripId: id,
            userId,
            role: 'maker',
            status: 'going',
            invitedAt: at,
            joinedAt: at,
            ...lastContact(tx, userId),
          })
          .run();
        const dates = { from: trip.from, to: trip.to };
        for (const h of trip.hunts) {
          const hunt = huntRow(tx, h.huntId);
          if (h.days && !daysWithin(h.days, intersectDays(huntDays(hunt.startDate, hunt.endDate) ?? [], [dates]))) {
            throw new ValidationError('Pick days within the hunt and the trip');
          }
          insertHuntItem(tx, id, userId, h.huntId, 'everyone', [], 'trip', '', 1);
          markGoing(tx, userId, hunt, dates, h.days ?? null);
        }
        const invited = inviteTx(tx, loadTripState(tx, id) ?? missing(), userId, trip.invite, trip.note);
        return { id, invited };
      }),
    );
  }

  get(tripId: number, userId: string): Promise<TripState | null> {
    return settle(() => {
      const state = loadTripState(this.db, tripId);
      const me = state?.members.find((m) => m.user.id === userId);
      return state && me && (me.status === 'going' || me.status === 'invited') ? state : null;
    });
  }

  changes(
    tripId: number,
    userId: string,
    after: number,
    page?: { readonly limit?: number | undefined; readonly before?: number | undefined },
  ): Promise<TripChanges | null> {
    return settle(() => {
      const row = this.db
        .select({ rev: trips.rev, planRev: trips.planRev, infoRev: trips.infoRev })
        .from(trips)
        .innerJoin(tripMembers, and(eq(tripMembers.tripId, trips.id), eq(tripMembers.userId, userId)))
        .where(and(eq(trips.id, tripId), inArray(tripMembers.status, ['invited', 'going'])))
        .get();
      if (!row) return null;
      const changed = { rev: row.rev, planChanged: Math.max(row.planRev, row.infoRev) > after };
      const paged = page?.limit !== undefined || page?.before !== undefined;
      // Nearly every ask: a page looks every 30 seconds, and nothing happened.
      if (!paged && row.rev <= after) return { ...changed, hasMore: false, log: null };
      const trip = loadTripState(this.db, tripId);
      if (!trip) return { ...changed, hasMore: false, log: null };
      const events = loadTripEvents(this.db, tripId);
      return { ...changed, hasMore: false, log: { trip, events } };
    });
  }

  update(
    tripId: number,
    userId: string,
    change: { rev: number; name?: string; from?: string; to?: string },
  ): Promise<void> {
    return settle(() => {
      this.db.transaction((tx) => {
        const state = onTrip(tx, tripId, userId);
        if (!canEditTrip(goingMember(state, userId))) throw new ForbiddenError('Only editors change the trip');
        if (state.infoRev > change.rev) throw new StaleChangeError('Someone changed the trip a moment ago');
        const from = change.from ?? state.from;
        const to = change.to ?? state.to;
        if (from > to) throw new ValidationError('"from" must not be after "to"');
        if (dayCount(from, to) > MAX_TRIP_DAYS) {
          throw new ValidationError(`A trip can be at most ${String(MAX_TRIP_DAYS)} days`);
        }
        const rev = state.rev + 1;
        tx.update(trips)
          .set({ name: change.name ?? state.name, fromDate: from, toDate: to, rev, infoRev: rev })
          .where(eq(trips.id, tripId))
          .run();
        moveHomeBys(tx, state, { from, to }, new Date());
      });
    });
  }

  remove(tripId: number, userId: string): Promise<void> {
    return settle(() => {
      this.db.transaction((tx) => {
        const state = onTrip(tx, tripId, userId);
        if (!isMaker(goingMember(state, userId)))
          throw new ForbiddenError('Only the person who made it deletes a trip');
        if (state.endedAt === null && (hasBegun(tx, tripId) || hasAlarm(tx, tripId))) {
          throw new ConflictError('Everyone has to be home safe before you delete a trip');
        }
        enqueueTripPhotosTx(tx, [tripId]);
        tx.delete(trips).where(eq(trips.id, tripId)).run();
      });
    });
  }

  addItem(tripId: number, userId: string, item: TripItemInput): Promise<number> {
    return settle(() =>
      this.db.transaction((tx) => {
        const state = onTrip(tx, tripId, userId);
        const me = goingOrForbidden(state, userId);
        if (!canAddItem(me, item.audience)) throw new ForbiddenError('Only editors add plans for everyone');
        if (state.items.length >= MAX_TRIP_ITEMS) {
          throw new ConflictError(`A trip can have at most ${String(MAX_TRIP_ITEMS)} plans`);
        }
        const people = audiencePeople(state, userId, item.audience, item.people);
        const seenBy = item.audience === 'everyone' ? 'trip' : item.seenBy;
        const rev = state.rev + 1;
        let id: number;
        if (item.kind === 'hunt') {
          const hunt = huntRow(tx, item.huntId);
          const there = huntPlanFor(state, item.huntId, userId, item.audience, seenBy);
          if (there) {
            joinHuntItem(tx, there, userId, item.audience, people, item.note, rev);
            id = there.id;
          } else {
            id = insertHuntItem(tx, tripId, userId, item.huntId, item.audience, people, seenBy, item.note, rev);
          }
          // The person adding it is in: marked Going for its days inside their own dates. Others answer.
          markGoing(tx, userId, hunt, memberDates(state, me), null);
        } else {
          checkPinDays(state, people, item.days);
          id = tx
            .insert(tripItems)
            .values({
              tripId,
              addedBy: userId,
              audience: item.audience,
              kind: item.kind,
              lat: item.spot.lat,
              lon: item.spot.lon,
              radiusM: item.spot.radiusM,
              name: item.name,
              note: item.note,
              publicLandId: item.spot.publicLandId,
              county: item.spot.county,
              seenBy,
              rev,
              createdAt: nowIso(),
            })
            .returning({ id: tripItems.id })
            .get().id;
          writePeople(tx, id, people, true);
          writeItemDays(tx, id, item.days);
        }
        bumpTripRev(tx, tripId, rev);
        return id;
      }),
    );
  }

  updateItem(tripId: number, itemId: number, userId: string, change: TripItemChange): Promise<void> {
    return settle(() => {
      this.db.transaction((tx) => {
        const state = onTrip(tx, tripId, userId);
        const me = goingOrForbidden(state, userId);
        const item = itemOf(state, itemId);
        if (!canChangeItem(me, item)) throw new ForbiddenError('Only its owner changes this plan');
        if (item.rev > change.rev) throw new StaleChangeError('Someone changed this plan a moment ago');
        const audience = change.audience ?? item.audience;
        if (audience !== item.audience && !canAddItem(me, audience)) {
          throw new ForbiddenError('Only editors make plans for everyone');
        }
        const isHunt = item.kind === 'hunt';
        if (isHunt && (change.kind !== undefined || change.spot !== undefined || change.days !== undefined)) {
          throw new ValidationError('A hunt keeps its own place and days');
        }
        // A plan for everyone that an editor makes their own becomes theirs, whoever added it.
        const addedBy = audience !== 'everyone' && item.audience === 'everyone' ? userId : item.addedBy;
        const twice =
          audience === 'everyone'
            ? state.items.some((i) => i.id !== itemId && i.audience === 'everyone' && i.hunt?.id === item.hunt?.id)
            : haveHunt(state, item).has(addedBy);
        if (isHunt && twice) throw new ConflictError('This hunt is on the trip');
        const rev = state.rev + 1;
        const spot = change.spot;
        tx.update(tripItems)
          .set({
            audience,
            addedBy,
            seenBy: audience === 'everyone' ? 'trip' : (change.seenBy ?? item.seenBy),
            note: change.note ?? item.note,
            ...(isHunt
              ? {}
              : {
                  kind: change.kind ?? item.kind,
                  name: change.name ?? item.name,
                  ...(spot
                    ? {
                        lat: spot.lat,
                        lon: spot.lon,
                        radiusM: spot.radiusM,
                        publicLandId: spot.publicLandId,
                        county: spot.county,
                      }
                    : {}),
                }),
            rev,
          })
          .where(eq(tripItems.id, itemId))
          .run();
        if (change.audience !== undefined || change.people !== undefined) {
          const people = audiencePeople(
            state,
            addedBy,
            audience,
            change.people ?? item.people.filter((p) => p.on).map((p) => p.userId),
          );
          tx.delete(tripItemPeople).where(eq(tripItemPeople.itemId, itemId)).run();
          writePeople(tx, itemId, people, true);
        }
        if (change.days !== undefined) {
          checkPinDays(state, peopleIds(state, itemId), change.days);
          writeItemDays(tx, itemId, change.days);
        }
        bumpTripRev(tx, tripId, rev);
      });
    });
  }

  removeItem(tripId: number, itemId: number, userId: string, rev: number): Promise<void> {
    return settle(() => {
      this.db.transaction((tx) => {
        const state = onTrip(tx, tripId, userId);
        const item = itemOf(state, itemId);
        if (!canChangeItem(goingOrForbidden(state, userId), item)) {
          throw new ForbiddenError('Only its owner removes this plan');
        }
        if (item.rev > rev) throw new StaleChangeError('Someone changed this plan a moment ago');
        tx.delete(tripItems).where(eq(tripItems.id, itemId)).run();
        bumpTripRev(tx, tripId, state.rev + 1);
      });
    });
  }

  setItemMe(tripId: number, itemId: number, userId: string, on: boolean): Promise<void> {
    return settle(() => {
      this.db.transaction((tx) => {
        const state = onTrip(tx, tripId, userId);
        const me = goingOrForbidden(state, userId);
        const item = itemOf(state, itemId);
        const rev = state.rev + 1;
        if (item.audience === 'everyone') {
          writePeople(tx, itemId, [userId], on);
          // They say so themselves: with none of the others' days in their dates, they get the hunt's own days there.
          const dates = memberDates(state, me);
          if (
            on &&
            item.hunt &&
            !markIn(tx, state, item, userId, dates) &&
            !markGoing(tx, userId, item.hunt, dates, null)
          ) {
            throw new ValidationError('This hunt is outside your dates');
          }
        } else {
          const named = item.people.some((p) => p.on && p.userId === userId);
          if (on) {
            if (!named) throw new ForbiddenError('Only its people are on this plan');
          } else if (named) {
            tx.delete(tripItemPeople)
              .where(and(eq(tripItemPeople.itemId, itemId), eq(tripItemPeople.userId, userId)))
              .run();
            const left = item.people.filter((p) => p.on && p.userId !== userId);
            const next = left.find((p) => goingMember(state, p.userId));
            if (!next) tx.delete(tripItems).where(eq(tripItems.id, itemId)).run();
            else if (item.addedBy === userId) passItemOn(tx, state, item, userId, rev);
          }
        }
        tx.update(tripItems).set({ rev }).where(eq(tripItems.id, itemId)).run();
        bumpTripRev(tx, tripId, rev);
      });
    });
  }

  setMe(tripId: number, userId: string, change: TripMeChange): Promise<void> {
    return settle(() => {
      this.db.transaction((tx) => {
        const state = onTrip(tx, tripId, userId);
        const me = state.members.find((m) => m.user.id === userId) ?? missing();
        if (change.status === 'declined' || (change.status === 'left' && me.status === 'invited')) {
          if (me.status !== 'invited') throw new ConflictError('Leave the trip instead');
          tx.update(tripMembers)
            .set({ status: 'declined' })
            .where(and(eq(tripMembers.tripId, tripId), eq(tripMembers.userId, userId)))
            .run();
          bumpTripRev(tx, tripId, state.rev + 1);
          return;
        }
        if (change.status === 'left') {
          if (isOutIn(state, userId) || hasAlarm(tx, tripId, userId)) {
            throw new ConflictError('Check in as home safe first');
          }
          leaveTx(tx, state, userId);
          return;
        }
        joinTx(tx, state, me, change);
      });
    });
  }

  invite(tripId: number, userId: string, toIds: readonly string[], note = ''): Promise<{ invited: string[] }> {
    return settle(() =>
      this.db.transaction((tx) => {
        const state = onTrip(tx, tripId, userId);
        if (!canInvite(goingMember(state, userId))) throw new ForbiddenError('Only editors invite people');
        return { invited: inviteTx(tx, state, userId, toIds, note) };
      }),
    );
  }

  setPerson(tripId: number, userId: string, otherId: string, canEdit: boolean): Promise<void> {
    return settle(() => {
      this.db.transaction((tx) => {
        const state = onTrip(tx, tripId, userId);
        if (!isMaker(goingMember(state, userId))) throw new ForbiddenError('Only the person who made it decides this');
        const other = goingMember(state, otherId);
        if (!other) throw new NotFoundError('They are not on this trip');
        if (other.role === 'maker') throw new ValidationError('The maker always edits the trip');
        tx.update(tripMembers)
          .set({ role: canEdit ? 'editor' : 'member' })
          .where(and(eq(tripMembers.tripId, tripId), eq(tripMembers.userId, otherId)))
          .run();
        bumpTripRev(tx, tripId, state.rev + 1);
      });
    });
  }

  removePerson(tripId: number, userId: string, otherId: string): Promise<void> {
    return settle(() => {
      this.db.transaction((tx) => {
        const state = onTrip(tx, tripId, userId);
        if (!isMaker(goingMember(state, userId)))
          throw new ForbiddenError('Only the person who made it removes people');
        if (otherId === userId) throw new ValidationError('Leave the trip instead');
        const other = state.members.find((m) => m.user.id === otherId);
        if (!other || (other.status !== 'going' && other.status !== 'invited')) {
          throw new NotFoundError('They are not on this trip');
        }
        if (other.status === 'invited') {
          tx.delete(tripMembers)
            .where(and(eq(tripMembers.tripId, tripId), eq(tripMembers.userId, otherId)))
            .run();
          bumpTripRev(tx, tripId, state.rev + 1);
          return;
        }
        if (isOutIn(state, otherId) || hasAlarm(tx, tripId, otherId)) {
          throw new ConflictError('They have to be home safe first');
        }
        leaveTx(tx, state, otherId);
      });
    });
  }

  checkIn(tripId: number, userId: string, input: CheckInInput): Promise<number> {
    return settle(() =>
      this.db.transaction((tx) => {
        const state = onTrip(tx, tripId, userId);
        goingOrForbidden(state, userId);
        return checkInTx(tx, state, userId, input);
      }),
    );
  }

  heard(tripId: number, userId: string, aboutId: string, input: HeardInput): Promise<number> {
    return settle(() =>
      this.db.transaction((tx) => {
        const state = onTrip(tx, tripId, userId);
        goingOrForbidden(state, userId);
        return heardTx(tx, state, { userId }, aboutId, input);
      }),
    );
  }

  answerDue(tripId: number, userId: string, input: DueAnswerInput): Promise<number> {
    return settle(() =>
      this.db.transaction((tx) => {
        const state = onTrip(tx, tripId, userId);
        goingOrForbidden(state, userId);
        return answerDueTx(tx, state, userId, input);
      }),
    );
  }

  undoCheckIn(tripId: number, eventId: number, userId: string): Promise<void> {
    return settle(() => {
      this.db.transaction((tx) => {
        undoTx(tx, onTrip(tx, tripId, userId), eventId, { userId });
      });
    });
  }

  savePhonePlace(tripId: number, eventId: number, userId: string, place: PhonePlace): Promise<void> {
    return settle(() => {
      this.db.transaction((tx) => {
        goingOrForbidden(onTrip(tx, tripId, userId), userId);
        savePhonePlaceTx(tx, tripId, eventId, userId, place);
      });
    });
  }

  setVehicle(tripId: number, userId: string, input: TripVehicleInput): Promise<void> {
    return settle(() => {
      this.db.transaction((tx) => {
        const state = onTrip(tx, tripId, userId);
        goingOrForbidden(state, userId);
        setVehicleTx(tx, state, userId, input);
      });
    });
  }

  clearPhonePlaces(now: Date): Promise<number> {
    return settle(() => clearPhonePlaces(this.db, now));
  }

  say(
    tripId: number,
    userId: string,
    input: MessageInput,
  ): Promise<{ readonly id: number; readonly rev: number; readonly photos: readonly TripPhotoState[] }> {
    return settle(() =>
      this.db.transaction((tx) => {
        const state = onTrip(tx, tripId, userId);
        return sayTx(tx, state, userId, input);
      }),
    );
  }

  removeMessage(tripId: number, eventId: number, userId: string): Promise<void> {
    return settle(() => {
      this.db.transaction((tx) => {
        const state = onTrip(tx, tripId, userId);
        removeMessageTx(tx, state, eventId, userId);
      });
    });
  }

  markSeen(tripId: number, userId: string, rev: number): Promise<{ readonly seenRev: number }> {
    return settle(() => this.db.transaction((tx) => markSeenTx(tx, tripId, userId, rev)));
  }

  setLastOnline(tripId: number, userId: string, at: string): Promise<void> {
    return settle(() => {
      this.db.transaction((tx) => {
        setLastOnlineTx(tx, tripId, userId, at);
      });
    });
  }

  preparePhotoUpload(
    tripId: number,
    photoId: number,
    userId: string,
  ): Promise<{ readonly storageKey: string; readonly uploadedAt: string | null; readonly thumbBytes: number | null }> {
    return settle(() => this.db.transaction((tx) => preparePhotoUploadTx(tx, tripId, photoId, userId)));
  }

  completePhotoUpload(
    tripId: number,
    photoId: number,
    userId: string,
    kind: 'full' | 'thumb',
    bytes: number,
  ): Promise<{ readonly photo: TripPhotoState; readonly event: TripEventState; readonly rev: number } | null> {
    return settle(() =>
      this.db.transaction((tx) => {
        const state = onTrip(tx, tripId, userId);
        const me = state.members.find((m) => m.user.id === userId);
        if (me?.status !== 'going') return null;
        const row = tx
          .select({
            id: tripPhotos.id,
            eventId: tripPhotos.eventId,
            byId: tripPhotos.byId,
            width: tripPhotos.width,
            height: tripPhotos.height,
            alt: tripPhotos.alt,
            bytes: tripPhotos.bytes,
            uploadedAt: tripPhotos.uploadedAt,
            removedAt: tripEvents.removedAt,
          })
          .from(tripPhotos)
          .innerJoin(tripEvents, eq(tripEvents.id, tripPhotos.eventId))
          .where(and(eq(tripPhotos.tripId, tripId), eq(tripPhotos.id, photoId)))
          .get();
        if (row?.byId !== userId || row.removedAt !== null) return null;

        let rev = state.rev;
        let nextBytes = row.bytes;
        let ready = row.uploadedAt !== null;
        if (kind === 'thumb') {
          tx.update(tripPhotos).set({ thumbBytes: bytes }).where(eq(tripPhotos.id, photoId)).run();
        } else if (row.uploadedAt === null) {
          const now = new Date().toISOString();
          rev = state.rev + 1;
          nextBytes = bytes;
          ready = true;
          tx.update(tripPhotos).set({ bytes, uploadedAt: now }).where(eq(tripPhotos.id, photoId)).run();
          tx.update(tripEvents).set({ rev }).where(eq(tripEvents.id, row.eventId)).run();
          tx.update(trips).set({ rev }).where(eq(trips.id, tripId)).run();
        } else {
          // Idempotent re-upload: update byte count without bumping trip rev again.
          nextBytes = bytes;
          tx.update(tripPhotos).set({ bytes }).where(eq(tripPhotos.id, photoId)).run();
        }

        const event = loadTripEvents(tx, tripId, [row.eventId])[0];
        if (!event) return null;
        return {
          photo: {
            id: row.id,
            width: row.width,
            height: row.height,
            alt: row.alt,
            ready,
            bytes: nextBytes,
          },
          event,
          rev,
        };
      }),
    );
  }

  getPhotoForRead(
    tripId: number,
    photoId: number,
    userId: string,
  ): Promise<{
    readonly storageKey: string;
    readonly hasThumb: boolean;
    readonly bytes: number | null;
    readonly thumbBytes: number | null;
  } | null> {
    return settle(() =>
      this.db.transaction((tx) => {
        try {
          return getPhotoForReadTx(tx, tripId, photoId, userId);
        } catch (err) {
          if (err instanceof NotFoundError) return null;
          throw err;
        }
      }),
    );
  }

  listUploadedPhotos(tripId: number, userId: string): Promise<readonly UploadedPhotoItem[] | null> {
    return settle(() =>
      this.db.transaction((tx) => {
        try {
          const state = onTrip(tx, tripId, userId);
          const me = state.members.find((m) => m.user.id === userId);
          if (me?.status !== 'going') return null;
          return listUploadedPhotosDb(tx, tripId);
        } catch (err) {
          if (err instanceof NotFoundError) return null;
          throw err;
        }
      }),
    );
  }

  knownPhotoKeys(): Promise<ReadonlySet<string>> {
    return settle(() => {
      const keys = new Set<string>();
      for (const r of this.db.select({ k: tripPhotos.storageKey }).from(tripPhotos).all()) keys.add(r.k);
      for (const r of this.db.select({ k: photoDeletes.storageKey }).from(photoDeletes).all()) keys.add(r.k);
      return keys;
    });
  }

  leaveAll(userId: string): Promise<void> {
    return settle(() => {
      this.db.transaction((tx) => {
        const ids = tx
          .select({ id: tripMembers.tripId })
          .from(tripMembers)
          .where(and(eq(tripMembers.userId, userId), inArray(tripMembers.status, ['invited', 'going'])))
          .all()
          .map((r) => r.id);
        for (const id of ids) {
          deleteUserPhotosTx(tx, id, userId);
          const state = loadTripState(tx, id);
          if (!state) continue;
          if (goingMember(state, userId)) leaveTx(tx, state, userId);
          else {
            tx.delete(tripMembers)
              .where(and(eq(tripMembers.tripId, id), eq(tripMembers.userId, userId)))
              .run();
          }
        }
      });
    });
  }

  suspendUser(userId: string): Promise<readonly SuspendedTripEffect[]> {
    return settle(() =>
      this.db.transaction((tx) => {
        const ids = tx
          .select({ id: tripMembers.tripId })
          .from(tripMembers)
          .where(and(eq(tripMembers.userId, userId), inArray(tripMembers.status, ['invited', 'going'])))
          .all()
          .map((r) => r.id);
        const effects: SuspendedTripEffect[] = [];
        for (const id of ids) {
          const state = loadTripState(tx, id);
          if (!state) continue;
          if (goingMember(state, userId)) {
            // Admin suspension overrides Stage 2's "cannot remove someone who is out" check and cancels due timers.
            leaveTx(tx, state, userId);
            const after = tx.select({ rev: trips.rev }).from(trips).where(eq(trips.id, id)).get();
            effects.push({ tripId: id, deleted: !after, rev: after?.rev ?? null });
          } else {
            tx.delete(tripMembers)
              .where(and(eq(tripMembers.tripId, id), eq(tripMembers.userId, userId)))
              .run();
            const rev = state.rev + 1;
            bumpTripRev(tx, id, rev);
            effects.push({ tripId: id, deleted: false, rev });
          }
        }
        tx.delete(tripFollowers).where(eq(tripFollowers.friendId, userId)).run();
        return effects;
      }),
    );
  }
}

/** How many trip invites wait for this user, on trips that haven't ended. */
export function countTripInvites(db: SqliteDb, userId: string, today: string): number {
  return (
    db
      .select({ n: count() })
      .from(tripMembers)
      .innerJoin(trips, eq(trips.id, tripMembers.tripId))
      .where(and(eq(tripMembers.userId, userId), eq(tripMembers.status, 'invited'), gte(trips.toDate, today)))
      .get()?.n ?? 0
  );
}

/** Of two plans that become one, who may see it is the more private of the two. */
const PRIVACY = ['trip', 'followers', 'me'] as const;

/**
 * Moves every trip plan on the dropped hunts to the kept one (a re-import merged them). A trip that already has the kept
 * hunt keeps that plan, and the people of the other join it. That is only for plans of the same kind of audience, or one
 * the whole trip sees joining the one for everyone: one kept from some of the trip stays its own plan, unless the same
 * person keeps both.
 */
export function moveTripItems(tx: SqliteTx, keepId: number, dropIds: readonly number[]): void {
  if (dropIds.length === 0) return;
  const moving = tx
    .select()
    .from(tripItems)
    .where(inArray(tripItems.huntId, [...dropIds]))
    .all();
  for (const item of moving) {
    const there = tx
      .select()
      .from(tripItems)
      .where(and(eq(tripItems.tripId, item.tripId), eq(tripItems.huntId, keepId), ne(tripItems.id, item.id)))
      .all();
    const forAll = there.find((k) => k.audience === 'everyone');
    const kept =
      item.audience === 'everyone'
        ? forAll
        : (there.find((k) => k.audience !== 'everyone' && k.addedBy === item.addedBy) ??
          (item.seenBy === 'trip' ? forAll : undefined));
    if (kept) {
      if (kept.audience !== 'everyone') {
        const seenBy = PRIVACY[Math.max(PRIVACY.indexOf(kept.seenBy), PRIVACY.indexOf(item.seenBy))] ?? 'me';
        const audience = kept.audience === 'one' && item.audience === 'one' ? 'one' : 'some';
        tx.update(tripItems).set({ seenBy, audience }).where(eq(tripItems.id, kept.id)).run();
      }
      const have = new Set(
        tx
          .select({ userId: tripItemPeople.userId })
          .from(tripItemPeople)
          .where(eq(tripItemPeople.itemId, kept.id))
          .all()
          .map((r) => r.userId),
      );
      for (const p of tx.select().from(tripItemPeople).where(eq(tripItemPeople.itemId, item.id)).all()) {
        if (!have.has(p.userId))
          tx.insert(tripItemPeople)
            .values({ ...p, itemId: kept.id })
            .run();
      }
      tx.delete(tripItems).where(eq(tripItems.id, item.id)).run();
    } else {
      tx.update(tripItems).set({ huntId: keepId }).where(eq(tripItems.id, item.id)).run();
    }
    // Open pages see the change on their next look.
    tx.update(trips)
      .set({ rev: sql`${trips.rev} + 1`, planRev: sql`${trips.rev} + 1` })
      .where(eq(trips.id, item.tripId))
      .run();
  }
}
