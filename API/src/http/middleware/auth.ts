import type { Context, MiddlewareHandler } from 'hono';
import type { SignedInSession } from '../../domain/auth.js';
import {
  ForbiddenError,
  MfaRequiredError,
  MfaStepUpError,
  NotFoundError,
  SessionExpiredError,
  UnauthorizedError,
  ValidationError,
} from '../../domain/errors.js';
import { ADMIN_AREA, hasPermission, type Permissions } from '../../domain/permissions.js';
import type { AuditActor } from '../../domain/stores.js';
import { TRIP_USER_HEADER } from '../../domain/trip-user.js';
import { STAFF_SESSION_MAX_AGE_MS } from '../../infra/auth/auth.js';
import type { ActingAdmin, AuthService } from '../../infra/auth/index.js';
import type { AppEnv } from '../types.js';

/** Sign-in is off: every protected route reports itself missing, so nothing is exposed by accident. */
export function authOrNotFound(c: Context<AppEnv>): AuthService {
  const auth = c.var.deps.auth;
  if (!auth) throw new NotFoundError(`No route for ${c.req.method} ${c.req.path}`);
  return auth;
}

async function signedIn(c: Context<AppEnv>): Promise<SignedInSession> {
  const session = await authOrNotFound(c).getSession(c.req.raw.headers);
  if (!session) throw new UnauthorizedError('Sign in required');
  return session;
}

/** Any signed-in user (their own account features). */
export const requireSession: MiddlewareHandler<AppEnv> = async (c, next) => {
  c.set('session', await signedIn(c));
  await next();
};

/** Refuses what a page says it sends for someone other than `userId`, who is signed in now. */
export function refuseOtherUser(c: Context<AppEnv>, userId: string): void {
  const named = c.req.header(TRIP_USER_HEADER);
  if (named !== undefined && named !== userId) {
    throw new UnauthorizedError('Someone else is signed in here now. Sign in again to go on.');
  }
}

/** What only reads. Everything else names its user, whatever it is. */
const READS = new Set(['GET', 'HEAD']);

/**
 * Refuses what a page sends for someone who isn't the one signed in now (after `requireSession`): theirs is never taken as
 * someone else's. A 401, on which a phone keeps what it wanted to send. A request that changes something has to say whose
 * it is (else 400); one that only reads may leave it out, as a picture's address can't say.
 */
export const requireNamedUser: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (!READS.has(c.req.method) && c.req.header(TRIP_USER_HEADER) === undefined) {
    throw new ValidationError('This page is out of date. Load it again, then try again.');
  }
  refuseOtherUser(c, c.var.session.user.id);
  await next();
};

/**
 * The signed-in user's id on a public route, or null (signed out, or sign-in off). For personal
 * filters only (a user's marked hunts); it never grants anything.
 */
export async function optionalSessionUser(c: Context<AppEnv>): Promise<string | null> {
  const auth = c.var.deps.auth;
  if (!auth) return null;
  return (await auth.getSession(c.req.raw.headers))?.user.id ?? null;
}

/** A signed-in staff member: admin-area access, MFA enrolled, and a sign-in under 12 hours old. */
async function staffSession(c: Context<AppEnv>): Promise<SignedInSession> {
  const auth = authOrNotFound(c);
  const session = await signedIn(c);
  if (!hasPermission(session.user.role, ADMIN_AREA)) {
    throw new ForbiddenError('You do not have permission to do this');
  }
  if (Date.now() - session.createdAt.getTime() > STAFF_SESSION_MAX_AGE_MS) {
    throw new SessionExpiredError('Sign in again to continue');
  }
  if (!(await auth.mfaEnrolled(session.user))) {
    throw new MfaRequiredError('Set up an authenticator app first');
  }
  if (!session.mfaVerified) {
    // Signed in with Google or Microsoft (or before this rule): the account has the app, this sign-in didn't use it.
    throw new MfaStepUpError('Enter a code from your authenticator app to continue');
  }
  return session;
}

function assertAllowed(session: SignedInSession, permissions: Permissions): void {
  if (!hasPermission(session.user.role, permissions)) {
    throw new ForbiddenError('You do not have permission to do this');
  }
}

/**
 * Guards a whole staff router (`/api/admin`): see `staffSession`. Each route still names its own
 * permission with `allow`.
 */
export const requireStaff: MiddlewareHandler<AppEnv> = async (c, next) => {
  c.set('session', await staffSession(c));
  await next();
};

/**
 * A route's own permission, inside a router guarded by `requireStaff`. Put it first, before
 * validators, so nothing about the request is examined for someone who may not make it.
 */
export function allow(permissions: Permissions): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const session = c.get('session') as SignedInSession | undefined;
    // Mounted outside a staff router by mistake: refuse rather than skip the staff checks.
    if (!session) throw new UnauthorizedError('Sign in required');
    assertAllowed(session, permissions);
    await next();
  };
}

/**
 * A single staff endpoint outside the admin router: `requireStaff` plus `allow` in one.
 * Routes name the exact permission they need; never check role names.
 */
export function requirePermission(permissions: Permissions): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const session = await staffSession(c);
    assertAllowed(session, permissions);
    c.set('session', session);
    await next();
  };
}

/** Who is acting, for the audit log (after `requireSession` / `requirePermission`). */
export function actorOf(c: Context<AppEnv>): AuditActor {
  const user = c.var.session.user;
  return { userId: user.id, label: user.email, requestId: c.var.requestId };
}

/** The acting admin for Better Auth's admin API: their headers (it re-checks the session) and audit actor. */
export function actingAdmin(c: Context<AppEnv>): ActingAdmin {
  return { headers: c.req.raw.headers, actor: actorOf(c) };
}
