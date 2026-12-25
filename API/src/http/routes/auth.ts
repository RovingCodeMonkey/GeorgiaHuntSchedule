import { Hono } from 'hono';
import type { AuthPublicConfig } from '../../domain/auth.js';
import type { MarkView } from '../../domain/marks.js';
import type { SavedSearch } from '../../domain/saved-search.js';
import { ADMIN_AREA, hasPermission } from '../../domain/permissions.js';
import { startsBy } from '../../domain/trip-events.js';
import { STAFF_SESSION_MAX_AGE_MS } from '../../infra/auth/auth.js';
import type { AppEnv } from '../types.js';
import { georgiaToday } from '../../lib/georgia-today.js';

const DISABLED: AuthPublicConfig = { enabled: false, signupMode: 'invite', providers: [], minPasswordLength: 0 };

/** The signed-in user as the Web app sees it. */
export interface MeUser {
  readonly id: string;
  readonly email: string;
  readonly name: string;
  readonly role: string | null;
  readonly emailVerified: boolean;
  readonly twoFactorEnabled: boolean;
  /** An authenticator app is set up (required for the admin area). */
  readonly mfaEnrolled: boolean;
  /**
   * This sign-in proved the authenticator app (the code step, a trusted device, or a code entered
   * since). Staff with an app who signed in with Google or Microsoft enter a code before the admin area.
   */
  readonly mfaVerified: boolean;
  /** Holds admin-area access (the server still checks every request). */
  readonly staff: boolean;
  /** Staff only: the sign-in is too old for the admin area; sign in again. */
  readonly staffSessionExpired: boolean;
  /** The "My marks" choice (saved on the account): which hunts every page shows, by the user's mark. */
  readonly show_marks: readonly MarkView[];
  /** Whether the user's last search is remembered ("Remember my last search", on by default). */
  readonly remember_search: boolean;
  /**
   * The search page's last search (its URL params), restored on a bare `/hunt/georgia`; null when there is none
   * or remembering is off.
   */
  readonly saved_search: SavedSearch | null;
  /** A sign-in provider's photo URL, or null (the Web shows initials). */
  readonly image: string | null;
  /** What is waiting for the user (the dot on their avatar). */
  readonly notices: MeNotices;
  /** The trip that is on for the user, for the strip under the header, so no page asks twice. */
  readonly trip_now: TripNowDto | null;
  /** The trips to keep on this phone for when it has no signal, each with its `rev`. */
  readonly phone_trips: readonly { readonly id: number; readonly rev: number }[];
  /**
   * Notifications on phones: the key a browser asks for them with, and whether this one gets them. Null while the server
   * sends none.
   */
  readonly push: { readonly key: string; readonly on: boolean } | null;
}

/** A trip that is on: from noon the day before the user's first day, or their first check-in, until they are home safe. */
export interface TripNowDto {
  readonly id: number;
  readonly name: string;
  /** Their own dates on it. */
  readonly from: string;
  readonly to: string;
  /** Null before their first check-in. */
  readonly state: 'leaving' | 'arrived' | 'out' | null;
  /** Where they are or are heading, in words. */
  readonly place: string | null;
  /** ISO timestamp. */
  readonly back_by: string | null;
  /** The site is asking whether they are back (at `place`) or home, by `at`; `step` as in `TripQuestionDto`. */
  readonly question: {
    readonly what: 'back' | 'home';
    readonly at: string;
    readonly place: string | null;
    readonly step: 1 | 2 | 3;
  } | null;
}

export interface MeNotices {
  /** Friend requests waiting for an answer. */
  readonly friend_requests: number;
  /** Hunt invites waiting for an answer (on hunts that haven't ended). */
  readonly hunt_invites: number;
  /** Trip invites waiting for an answer (on trips that haven't ended). */
  readonly trip_invites: number;
}

export interface MeResponse {
  readonly config: AuthPublicConfig;
  readonly user: MeUser | null;
}

/**
 * GET /api/auth-config — what the sign-in screens should offer (public, no secrets).
 * Better Auth's own endpoints live under /api/auth/* (mounted in app.ts).
 */
export const authConfigRoutes = new Hono<AppEnv>().get('/', (c) => {
  const auth = c.var.deps.auth;
  return c.json(auth ? auth.publicConfig() : DISABLED);
});

/**
 * GET /api/me — sign-in options plus the current user (null when signed out or sign-in is off),
 * in one request so every page load costs a single call.
 */
export const meRoutes = new Hono<AppEnv>().get('/', async (c) => {
  c.header('Cache-Control', 'no-store');
  const auth = c.var.deps.auth;
  if (!auth) return c.json<MeResponse>({ config: DISABLED, user: null });
  const session = await auth.getSession(c.req.raw.headers);
  if (!session) return c.json<MeResponse>({ config: auth.publicConfig(), user: null });
  const { user } = session;
  const staff = hasPermission(user.role, ADMIN_AREA);
  const now = new Date();
  const { config, stores } = c.var.deps;
  const own = await stores.userBootstrap(user.id, georgiaToday(now), startsBy(now));
  return c.json<MeResponse>({
    config: auth.publicConfig(),
    user: {
      ...user,
      mfaEnrolled: await auth.mfaEnrolled(user),
      mfaVerified: session.mfaVerified,
      staff,
      staffSessionExpired: staff && Date.now() - session.createdAt.getTime() > STAFF_SESSION_MAX_AGE_MS,
      show_marks: own.showMarks,
      remember_search: own.rememberSearch,
      saved_search: own.savedSearch,
      notices: {
        friend_requests: own.waiting.friendRequests,
        hunt_invites: own.waiting.huntInvites,
        trip_invites: own.waiting.tripInvites,
      },
      trip_now: own.tripNow && {
        id: own.tripNow.id,
        name: own.tripNow.name,
        from: own.tripNow.from,
        to: own.tripNow.to,
        state: own.tripNow.state,
        place: own.tripNow.place,
        back_by: own.tripNow.backBy,
        question: own.tripNow.question,
      },
      phone_trips: own.phoneTrips.map(({ id, rev }) => ({ id, rev })),
      push: config.push && {
        key: config.push.publicKey,
        on: (await stores.devices.ofSession(session.sessionId)) !== null,
      },
    },
  });
});
