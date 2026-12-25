/**
 * User management for the admin area: list, role, disable/enable (and approve), signed-in
 * devices, delete, re-send an invitation.
 *
 * Every call goes through Better Auth's admin API with the acting admin's request headers, so its
 * own permission check and our `hooks.before` (staff MFA, the last-admin guard) run as well as
 * the HTTP layer's `allow`. Better Auth's errors become the app's typed errors.
 */
import { APIError } from 'better-auth/api';
import { SIGN_IN_PROVIDERS, type ManagedSession, type ManagedUser, type UserStatus } from '../../domain/auth.js';
import {
  AppError,
  ConflictError,
  ForbiddenError,
  MfaRequiredError,
  MfaStepUpError,
  NotFoundError,
  SessionExpiredError,
  UnauthorizedError,
  ValidationError,
} from '../../domain/errors.js';
import type { Mailer } from '../../domain/mail.js';
import type { RoleName } from '../../domain/permissions.js';
import type { AuditActor, AuditStore } from '../../domain/stores.js';
import { inviteEmail } from '../mail/templates.js';
import { PENDING_APPROVAL, type BetterAuthInstance } from './auth.js';

/** The list is for a staff team, not a user base: one page, newest first. */
export const MAX_LISTED_USERS = 1000;

/** Who is acting: their request headers (Better Auth re-checks the session) and the audit actor. */
export interface ActingAdmin {
  readonly headers: Headers;
  readonly actor: AuditActor;
}

export interface UserAdmin {
  list(by: ActingAdmin): Promise<{ users: ManagedUser[]; total: number }>;
  /** One account (callers have checked `user:get` or `user:list`). */
  get(userId: string): Promise<ManagedUser>;
  setRole(userId: string, role: RoleName, by: ActingAdmin): Promise<ManagedUser>;
  /** Disables the account and signs it out everywhere. */
  disable(userId: string, reason: string | null, by: ActingAdmin): Promise<ManagedUser>;
  /** Re-enables a disabled account, or approves a pending one. */
  enable(userId: string, by: ActingAdmin): Promise<ManagedUser>;
  sessions(userId: string, by: ActingAdmin): Promise<ManagedSession[]>;
  revokeSessions(userId: string, by: ActingAdmin): Promise<void>;
  remove(userId: string, by: ActingAdmin): Promise<void>;
  /** A new single-use link for an invitation not yet accepted; earlier links stop working. */
  resendInvite(userId: string, by: ActingAdmin): Promise<void>;
}

export interface UserAdminDeps {
  readonly auth: BetterAuthInstance;
  readonly mailer: Mailer;
  readonly audit: AuditStore;
  readonly inviteExpiresHours: number;
  /** Stores a single-use invitation token for the user and returns the link. */
  readonly issuePasswordLink: (userId: string) => Promise<string>;
}

interface StoredUser {
  readonly id: string;
  readonly email: string;
  readonly name: string;
  readonly role?: string | null | undefined;
  readonly banned?: boolean | null | undefined;
  readonly banReason?: string | null | undefined;
  readonly banExpires?: Date | string | null | undefined;
  readonly emailVerified: boolean;
  readonly twoFactorEnabled?: boolean | null | undefined;
  readonly createdAt: Date | string;
}

const PROVIDER_LABELS: Readonly<Record<string, string>> = { credential: 'password' };

export function createUserAdmin(deps: UserAdminDeps): UserAdmin {
  const { auth, audit } = deps;

  const record = (by: ActingAdmin, action: string, userId: string, after?: unknown): Promise<void> =>
    audit.record({ actor: by.actor, action, entity: 'user', entityId: userId, after });

  /** Refuses actions that would lock the acting admin out; their account page covers their own account. */
  const notSelf = (userId: string, by: ActingAdmin, what: string): void => {
    if (by.actor.userId === userId) throw new ConflictError(`You can't ${what} your own account here.`);
  };

  async function describe(users: readonly StoredUser[]): Promise<ManagedUser[]> {
    if (users.length === 0) return [];
    const ids = users.map((u) => u.id);
    const context = await auth.$context;
    const accounts = await context.adapter.findMany<{ userId: string; providerId: string }>({
      model: 'account',
      where: [{ field: 'userId', operator: 'in', value: ids }],
      // Without one, Better Auth reads 100 rows, and everyone after them would look like an unused invitation.
      limit: ids.length * SIGN_IN_PROVIDERS.length,
    });
    return users.map((u) => {
      const providers = accounts
        .filter((a) => a.userId === u.id)
        .map((a) => PROVIDER_LABELS[a.providerId] ?? a.providerId);
      const methods = [...new Set(providers)].sort();
      return {
        id: u.id,
        email: u.email,
        name: u.name,
        role: u.role ?? null,
        status: statusOf(u, providers.length > 0),
        disabledReason: isBanned(u) && u.banReason !== PENDING_APPROVAL ? (u.banReason ?? null) : null,
        emailVerified: u.emailVerified,
        mfaEnrolled: u.twoFactorEnabled === true,
        signInMethods: methods,
        createdAt: new Date(u.createdAt).toISOString(),
      };
    });
  }

  async function findUser(userId: string): Promise<StoredUser> {
    const context = await auth.$context;
    const user = (await context.internalAdapter.findUserById(userId)) as StoredUser | null;
    if (!user) throw new NotFoundError('No such user');
    return user;
  }

  async function describeOne(userId: string): Promise<ManagedUser> {
    const [user] = await describe([await findUser(userId)]);
    if (!user) throw new NotFoundError('No such user');
    return user;
  }

  return {
    async list(by) {
      const { users, total } = await translate(() =>
        auth.api.listUsers({
          headers: by.headers,
          query: { limit: MAX_LISTED_USERS, sortBy: 'createdAt', sortDirection: 'desc' },
        }),
      );
      return { users: await describe(users), total };
    },

    get: describeOne,

    async setRole(userId, role, by) {
      notSelf(userId, by, 'change the role of');
      const before = await findUser(userId);
      await translate(() => auth.api.setRole({ headers: by.headers, body: { userId, role } }));
      await record(by, 'user.set-role', userId, { from: before.role ?? null, to: role });
      return describeOne(userId);
    },

    async disable(userId, reason, by) {
      notSelf(userId, by, 'disable');
      await translate(() =>
        auth.api.banUser({ headers: by.headers, body: { userId, ...(reason ? { banReason: reason } : {}) } }),
      );
      await record(by, 'user.disable', userId, { reason });
      return describeOne(userId);
    },

    async enable(userId, by) {
      const before = await findUser(userId);
      if (!isBanned(before)) throw new ConflictError('This account is already active.');
      await translate(() => auth.api.unbanUser({ headers: by.headers, body: { userId } }));
      await record(by, before.banReason === PENDING_APPROVAL ? 'user.approve' : 'user.enable', userId);
      return describeOne(userId);
    },

    async sessions(userId, by) {
      await findUser(userId);
      const { sessions } = await translate(() => auth.api.listUserSessions({ headers: by.headers, body: { userId } }));
      const now = Date.now();
      return sessions
        .filter((s) => new Date(s.expiresAt).getTime() > now)
        .map((s) => ({
          createdAt: new Date(s.createdAt).toISOString(),
          expiresAt: new Date(s.expiresAt).toISOString(),
          ipAddress: s.ipAddress ?? null,
          userAgent: s.userAgent ?? null,
        }))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },

    async revokeSessions(userId, by) {
      notSelf(userId, by, 'sign out');
      await findUser(userId);
      await translate(() => auth.api.revokeUserSessions({ headers: by.headers, body: { userId } }));
      await record(by, 'user.revoke-sessions', userId);
    },

    async remove(userId, by) {
      notSelf(userId, by, 'delete');
      const before = await findUser(userId);
      await translate(() => auth.api.removeUser({ headers: by.headers, body: { userId } }));
      await audit.recordDeletedUser({
        actor: by.actor,
        action: 'user.remove',
        entity: 'user',
        entityId: userId,
        after: { email: before.email, role: before.role ?? null },
      });
    },

    async resendInvite(userId, by) {
      const [user] = await describe([await findUser(userId)]);
      if (!user) throw new NotFoundError('No such user');
      if (user.status !== 'invited') throw new ConflictError('This invitation has already been accepted.');
      const context = await auth.$context;
      // Earlier links for this account stop working.
      await context.adapter.deleteMany({
        model: 'verification',
        where: [
          { field: 'value', value: userId },
          { field: 'identifier', operator: 'starts_with', value: 'reset-password:' },
        ],
      });
      const url = await deps.issuePasswordLink(userId);
      await deps.mailer.send(inviteEmail(user.email, url, deps.inviteExpiresHours, by.actor.label));
      await record(by, 'user.resend-invite', userId, { email: user.email });
    },
  };
}

function isBanned(user: StoredUser): boolean {
  if (user.banned !== true) return false;
  // Better Auth lifts an expired ban at the next sign-in; show it as lifted already.
  return !user.banExpires || new Date(user.banExpires).getTime() > Date.now();
}

function statusOf(user: StoredUser, hasAccount: boolean): UserStatus {
  if (isBanned(user)) return user.banReason === PENDING_APPROVAL ? 'pending' : 'disabled';
  return hasAccount ? 'active' : 'invited';
}

/** Better Auth's HTTP-style errors as the app's typed errors (one error format for the Web app). */
async function translate<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (err) {
    if (err instanceof AppError || !(err instanceof APIError)) throw err;
    const body = (err.body ?? {}) as { message?: unknown; code?: unknown };
    const message = typeof body.message === 'string' && body.message ? body.message : err.message;
    switch (err.statusCode) {
      case 400:
        throw new ValidationError(message, { cause: err });
      case 401:
        throw body.code === 'SESSION_EXPIRED'
          ? new SessionExpiredError(message, { cause: err })
          : new UnauthorizedError(message, { cause: err });
      case 403:
        if (body.code === 'MFA_REQUIRED') throw new MfaRequiredError(message, { cause: err });
        if (body.code === 'MFA_STEP_UP') throw new MfaStepUpError(message, { cause: err });
        throw new ForbiddenError(message, { cause: err });
      case 404:
        throw new NotFoundError(message, { cause: err });
      case 409:
        throw new ConflictError(message, { cause: err });
      default:
        throw err;
    }
  }
}
