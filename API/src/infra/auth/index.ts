import { generateRandomString } from 'better-auth/crypto';
import type { AuthConfig } from '../../config/env.js';
import type { AuthPublicConfig, Principal, SignedInSession, SignInProvider } from '../../domain/auth.js';
import { ConflictError, ValidationError } from '../../domain/errors.js';
import type { Mailer } from '../../domain/mail.js';
import { DEFAULT_ROLE, isRoleName, type RoleName } from '../../domain/permissions.js';
import type { AuditActor, AuditStore, LimitStore } from '../../domain/stores.js';
import type { Logger } from '../../lib/logger.js';
import type { AuthDatabase } from '../db/index.js';
import {
  friendInviteEmail,
  friendRequestEmail,
  huntInviteEmail,
  inviteEmail,
  type HuntInviteNotice,
} from '../mail/templates.js';
import { createBetterAuth, MIN_PASSWORD_LENGTH, type BetterAuthInstance } from './auth.js';
import { createUserAdmin, type UserAdmin } from './users.js';

export type { ActingAdmin, UserAdmin } from './users.js';

/** Invitation links stay valid this long (single use). */
export const INVITE_EXPIRES_HOURS = 72;

export interface InviteInput {
  readonly email: string;
  readonly name: string;
  readonly role: RoleName;
}

export interface AuthService {
  /** Better Auth's own endpoints (/api/auth/*). */
  handler(request: Request): Promise<Response>;
  getSession(headers: Headers): Promise<SignedInSession | null>;
  /** An authenticator app (TOTP) is set up: the MFA staff need. */
  mfaEnrolled(user: Principal): Promise<boolean>;
  publicConfig(): AuthPublicConfig;
  /**
   * Creates the account and emails a single-use link to choose a password (or continue with
   * Google/Microsoft). `headers` carry the inviting admin's session: Better Auth checks their
   * `user:create` and `user:set-role` permissions. Returns the link (for the CLI).
   */
  invite(
    input: InviteInput,
    by: { headers: Headers | null; actor: AuditActor },
  ): Promise<{ userId: string; url: string }>;
  /**
   * A user invites a friend to the site: creates the account (role `user`, email verified, not
   * held for approval: the inviter vouches) and emails the single-use link. With `userId` (an
   * account invited earlier and never used), only sends a fresh link. Audited with the user as actor.
   */
  inviteFriend(
    input: { email: string; name: string; userId?: string },
    by: { actor: AuditActor; inviterName: string; beforeSend?: (userId: string) => Promise<void> },
  ): Promise<{ userId: string }>;
  /** Emails a friend request notice (links to the Friends page). A delivery failure is logged, never thrown. */
  sendFriendRequestNotice(to: string, fromName: string): Promise<void>;
  /** Emails a hunt invite notice (links to the Friends page). A delivery failure is logged, never thrown. */
  sendHuntInviteNotice(to: string, invite: HuntInviteNotice): Promise<void>;
  /** User management for the admin area (`/api/admin/users`). */
  readonly users: UserAdmin;
  /** Better Auth's server API (user management endpoints). */
  readonly api: BetterAuthInstance['api'];
}

export interface AuthServiceDeps {
  readonly config: AuthConfig;
  readonly database: AuthDatabase;
  readonly mailer: Mailer;
  readonly audit: AuditStore;
  /** Counts staff codes entered to confirm a session (see `MFA_STEP_UP_LIMIT`). */
  readonly limits: LimitStore;
  readonly logger: Logger;
}

export function createAuthService(deps: AuthServiceDeps): AuthService {
  const auth = createBetterAuth(deps);
  const { config } = deps;

  const providers: SignInProvider[] = [
    'email',
    ...(config.google ? (['google'] as const) : []),
    ...(config.microsoft ? (['microsoft'] as const) : []),
  ];

  const users = createUserAdmin({
    auth,
    mailer: deps.mailer,
    audit: deps.audit,
    inviteExpiresHours: INVITE_EXPIRES_HOURS,
    issuePasswordLink,
  });

  return {
    handler: (request) => auth.handler(request),
    api: auth.api,
    users,

    async getSession(headers) {
      const found = await auth.api.getSession({ headers });
      if (!found) return null;
      const u = found.user;
      return {
        user: {
          id: u.id,
          email: u.email,
          name: u.name,
          role: u.role ?? null,
          twoFactorEnabled: u.twoFactorEnabled === true,
          emailVerified: u.emailVerified,
          image: u.image ?? null,
        },
        sessionId: found.session.id,
        createdAt: new Date(found.session.createdAt),
        mfaVerified: found.session.mfaVerifiedAt != null,
      };
    },

    mfaEnrolled: (user) => auth.mfaEnrolled(user),

    publicConfig: () => ({
      enabled: true,
      signupMode: config.signupMode,
      providers,
      minPasswordLength: MIN_PASSWORD_LENGTH,
    }),

    async invite(input, by) {
      if (!isRoleName(input.role)) throw new ValidationError(`Unknown role "${String(input.role)}"`);
      const email = input.email.trim().toLowerCase();
      const context = await auth.$context;
      if (await context.internalAdapter.findUserByEmail(email)) {
        throw new ConflictError('An account with this email already exists');
      }
      // The admin vouches for the address; whoever controls it (via this link, or a Google/
      // Microsoft sign-in with the same verified email) takes the account.
      const { user } = await auth.api.createUser({
        body: { email, name: input.name.trim(), role: input.role, data: { emailVerified: true } },
        ...(by.headers && { headers: by.headers }),
      });
      const url = await issuePasswordLink(user.id);
      await deps.mailer.send(inviteEmail(email, url, INVITE_EXPIRES_HOURS, by.actor.label));
      await deps.audit.record({
        actor: by.actor,
        action: 'user.invite',
        entity: 'user',
        entityId: user.id,
        after: { email, name: user.name, role: input.role },
      });
      return { userId: user.id, url };
    },

    async inviteFriend(input, by) {
      const email = input.email.trim().toLowerCase();
      let userId = input.userId;
      if (userId) {
        // Earlier links for this account stop working.
        const context = await auth.$context;
        await context.adapter.deleteMany({
          model: 'verification',
          where: [
            { field: 'value', value: userId },
            { field: 'identifier', operator: 'starts_with', value: 'reset-password:' },
          ],
        });
      } else {
        const { user } = await auth.api.createUser({
          body: { email, name: input.name.trim(), role: DEFAULT_ROLE, data: { emailVerified: true } },
        });
        userId = user.id;
      }
      const url = await issuePasswordLink(userId);
      if (by.beforeSend) await by.beforeSend(userId);
      await deps.audit.record({
        actor: by.actor,
        action: input.userId ? 'user.resend-invite' : 'user.invite',
        entity: 'user',
        entityId: userId,
        after: { email, by: 'friend' },
      });
      try {
        await deps.mailer.send(friendInviteEmail(email, url, INVITE_EXPIRES_HOURS, by.inviterName));
      } catch (error) {
        deps.logger.error('friend invite email failed', { error, userId });
      }
      return { userId };
    },

    async sendFriendRequestNotice(to, fromName) {
      try {
        await deps.mailer.send(friendRequestEmail(to, `${config.appUrl}/friends`, fromName));
      } catch (error) {
        deps.logger.warn('friend request email failed', { error });
      }
    },
    async sendHuntInviteNotice(to, invite) {
      try {
        await deps.mailer.send(huntInviteEmail(to, `${config.appUrl}/friends`, invite));
      } catch (error) {
        deps.logger.warn('hunt invite email failed', { error });
      }
    },
  };

  /**
   * A token in Better Auth's reset-password format, so its `/reset-password` endpoint consumes it
   * (once) and creates the password; only the lifetime differs from a reset link.
   */
  async function issuePasswordLink(userId: string): Promise<string> {
    const token = generateRandomString(32, 'a-z', 'A-Z', '0-9');
    const context = await auth.$context;
    await context.internalAdapter.createVerificationValue({
      identifier: `reset-password:${token}`,
      value: userId,
      expiresAt: new Date(Date.now() + INVITE_EXPIRES_HOURS * 60 * 60 * 1000),
    });
    return `${config.appUrl}/accept-invite?token=${encodeURIComponent(token)}`;
  }
}
