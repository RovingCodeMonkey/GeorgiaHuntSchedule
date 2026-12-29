import type { AuthContext } from '@better-auth/core';
import type { ClientMetadataResourceFetch } from '@better-auth/oauth-provider';
import { getLocalJwksSource } from '@better-auth/oauth-provider/internal';
import { generateRandomString, symmetricDecrypt } from 'better-auth/crypto';
import { requestToResourceInput, verifyAccessTokenRequest } from 'better-auth/oauth2';
import type { AuthConfig } from '../../config/env.js';
import type { AuthPublicConfig, EndedSession, Principal, SignedInSession, SignInProvider } from '../../domain/auth.js';
import { ConflictError, ValidationError } from '../../domain/errors.js';
import type { Mailer, MailMessage } from '../../domain/mail.js';
import { linkKeys } from '../../domain/link-keys.js';
import { DEFAULT_ROLE, isRoleName, OWNER_ROLE, parseRoles, type RoleName } from '../../domain/permissions.js';
import type { AssistantStore, AuditActor, AuditStore, LimitStore, TripStore } from '../../domain/stores.js';
import { backgroundTasks } from '../../lib/background.js';
import type { Logger } from '../../lib/logger.js';
import { keyFromStoredSecret } from '../../lib/totp.js';
import type { AuthDatabase } from '../db/index.js';
import {
  friendInviteEmail,
  friendRequestEmail,
  huntInviteEmail,
  inviteEmail,
  messageReportedEmail,
  nearbyAskReportedEmail,
  ownerNearbyAskEmail,
  ownerNearbyReportEmail,
  tripInviteEmail,
  type HuntInviteNotice,
  type TripInviteNotice,
} from '../mail/templates.js';
import { createBetterAuth, MIN_PASSWORD_LENGTH, type BetterAuthInstance } from './auth.js';
import { deleteUnverifiedAccounts } from './unverified.js';
import { createUserAdmin, type UserAdmin } from './users.js';

export type { ActingAdmin, UserAdmin } from './users.js';

/** Invitation links stay valid this long (single use). */
export const INVITE_EXPIRES_HOURS = 72;

/** Better Auth keeps each trusted device as a `verification` row with this identifier prefix (value: user id). */
const TRUST_DEVICE_PREFIX = 'trust-device-';

export interface InviteInput {
  readonly email: string;
  readonly name: string;
  readonly role: RoleName;
}

export interface VerifiedMcpToken {
  readonly userId: string;
  readonly clientId: string;
  readonly scopes: ReadonlySet<string>;
}

export class InvalidMcpTokenError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidMcpTokenError';
  }
}

export interface AuthService {
  /** Better Auth's own endpoints (/api/auth/*). */
  handler(request: Request): Promise<Response>;
  getSession(headers: Headers): Promise<SignedInSession | null>;
  /**
   * Has `listen` hear of each session of this server that ends before its time, to close what it opened. Someone with over
   * 100 sessions who ends them all: of the first 100 (as many as the library reads).
   */
  onSessionEnded(listen: (session: EndedSession) => void): void;
  /**
   * Verifies an MCP OAuth Bearer access token against the server's JWKS and checks live DB state
   * (consent still exists, client not disabled, user not banned). Throws `InvalidMcpTokenError`.
   */
  verifyMcpAccessToken(request: Request): Promise<VerifiedMcpToken>;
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
  /** Emails a trip invite notice (links to the trip). A delivery failure is logged, never thrown. */
  sendTripInviteNotice(to: string, tripId: number, invite: TripInviteNotice): Promise<void>;
  /** Emails the owner (`contactEmail`, else active admins) about a reported message. Never throws. */
  sendMessageReportNotice(
    report: { readonly reportId: number; readonly hasPhotos: boolean },
    contactEmail: string | null,
  ): Promise<void>;
  /** Emails the same people about a reported nearby ask. Never throws. */
  sendNearbyReportNotice(reportId: number, contactEmail: string | null): Promise<void>;
  /** Emails the overdue person whenever a nearby ask goes out about them, with a signed stop link. Never throws. */
  sendOwnerNearbyAskNotice(info: {
    readonly askId: number;
    readonly nonce: string;
    readonly ownerEmail: string;
    readonly areaLabel: string;
    readonly recipientCount: number;
    readonly requesterLabel: string;
    readonly isAuto: boolean;
  }): Promise<void>;
  /** Emails the overdue person when a recipient reports a nearby ask, with a signed stop link. Never throws. */
  sendOwnerNearbyReportNotice(info: {
    readonly askId: number;
    readonly nonce: string;
    readonly ownerEmail: string;
    readonly areaLabel: string;
    readonly reason: string;
  }): Promise<void>;
  /**
   * The way back in after a lost phone or a changed secret: removes the user's authenticator app
   * (and backup codes), signs out every session and forgets trusted devices, so the next sign-in
   * sets the app up again. Audited as `user.reset-mfa`. Returns the user id, or null when no account has the email.
   */
  resetMfa(email: string, by: { actor: AuditActor }): Promise<string | null>;
  /** Emails of accounts whose stored authenticator key this server's secrets can't decrypt. */
  unreadableMfa(): Promise<string[]>;
  /** The decrypted authenticator key (to print a code on a local site), or null without one. */
  totpKey(email: string): Promise<Uint8Array | null>;
  /** Sets (or replaces) a user's password and signs out their sessions. Returns false for an unknown user. */
  setPassword(userId: string, password: string): Promise<boolean>;
  /** Deletes sign-ups whose email was never confirmed (`UNVERIFIED_KEEP_DAYS`). Returns how many. */
  deleteUnverified(now: Date, signal?: AbortSignal): Promise<number>;
  /** Resolves once the sign-in emails on their way have been handed to the mail server. */
  emailsSent(): Promise<void>;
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
  /** Trips the user is on, left before their account is deleted. */
  readonly trips: Pick<TripStore, 'leaveAll'>;
  /** Checks live OAuth link state for `/mcp` tokens. Optional when assistants are disabled. */
  readonly assistants?: Pick<AssistantStore, 'hasActiveLink'>;
  /** Enables OAuth 2.1 + CIMD + JWT plugins for linked AI assistants (`ASSISTANTS=on`). */
  readonly assistantsEnabled?: boolean;
  /** Override CIMD network transport (tests only). */
  readonly cimdFetch?: ClientMetadataResourceFetch;
  readonly logger: Logger;
}

export function createAuthService(deps: AuthServiceDeps): AuthService {
  const background = backgroundTasks(deps.logger);
  const sessionListeners: ((session: EndedSession) => void)[] = [];
  const auth = createBetterAuth({
    ...deps,
    background,
    sessionEnded: (session) => {
      for (const listen of sessionListeners) listen(session);
    },
  });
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
    onSessionEnded: (listen) => {
      sessionListeners.push(listen);
    },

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
        accountCreatedAt: new Date(u.createdAt),
        mfaVerified: found.session.mfaVerifiedAt != null,
      };
    },

    mfaEnrolled: (user) => auth.mfaEnrolled(user),

    async verifyMcpAccessToken(request) {
      if (!deps.assistantsEnabled) {
        throw new InvalidMcpTokenError('Assistant linking is not enabled');
      }
      const authContext = await auth.$context;
      const localJwks = getLocalJwksSource(authContext as unknown as AuthContext, request);
      let claims;
      try {
        claims = await verifyAccessTokenRequest(requestToResourceInput(request), {
          ...localJwks,
          verifyOptions: {
            issuer: config.appUrl,
            audience: `${config.appUrl}/mcp`,
            requiredClaims: ['azp'],
          },
          jwksUrl: `${config.appUrl}/api/auth/jwks`,
        });
      } catch {
        throw new InvalidMcpTokenError('Access token is invalid or expired');
      }
      const userId = typeof claims.sub === 'string' ? claims.sub : '';
      const clientId =
        typeof claims.azp === 'string' ? claims.azp : typeof claims.client_id === 'string' ? claims.client_id : '';
      if (!userId || !clientId) {
        throw new InvalidMcpTokenError('Access token is missing subject or client');
      }
      const tokenScopes = new Set((typeof claims.scope === 'string' ? claims.scope : '').split(/\s+/).filter(Boolean));
      if (deps.assistants) {
        const live = await deps.assistants.hasActiveLink(userId, clientId);
        if (!live.active) {
          throw new InvalidMcpTokenError('Assistant link was revoked or account is disabled');
        }
        const liveScopes = new Set(live.scopes);
        const effective = new Set([...tokenScopes].filter((s) => liveScopes.has(s)));
        return { userId, clientId, scopes: effective };
      }
      return { userId, clientId, scopes: tokenScopes };
    },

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

    async resetMfa(email, by) {
      const context = await auth.$context;
      const found = await context.internalAdapter.findUserByEmail(email.trim().toLowerCase());
      if (!found) return null;
      const userId = found.user.id;
      await context.adapter.deleteMany({ model: 'twoFactor', where: [{ field: 'userId', value: userId }] });
      await context.internalAdapter.updateUser(userId, { twoFactorEnabled: false });
      await context.internalAdapter.deleteUserSessions(userId);
      await context.adapter.deleteMany({
        model: 'verification',
        where: [
          { field: 'value', value: userId },
          { field: 'identifier', operator: 'starts_with', value: TRUST_DEVICE_PREFIX },
        ],
      });
      await deps.audit.record({
        actor: by.actor,
        action: 'user.reset-mfa',
        entity: 'user',
        entityId: userId,
        after: { email: found.user.email, twoFactorEnabled: false },
      });
      return userId;
    },

    async unreadableMfa() {
      const context = await auth.$context;
      const rows = await context.adapter.findMany<{ userId: string; secret: string }>({ model: 'twoFactor' });
      const unreadable: string[] = [];
      for (const row of rows) {
        try {
          await symmetricDecrypt({ key: context.secretConfig, data: row.secret });
        } catch {
          const user = await context.internalAdapter.findUserById(row.userId);
          unreadable.push(user?.email ?? row.userId);
        }
      }
      return unreadable;
    },

    async totpKey(email) {
      const context = await auth.$context;
      const found = await context.internalAdapter.findUserByEmail(email.trim().toLowerCase());
      if (!found) return null;
      const row = await context.adapter.findOne<{ secret: string }>({
        model: 'twoFactor',
        where: [{ field: 'userId', value: found.user.id }],
      });
      if (!row) return null;
      return keyFromStoredSecret(await symmetricDecrypt({ key: context.secretConfig, data: row.secret }));
    },

    async setPassword(userId, password) {
      const context = await auth.$context;
      const user = await context.internalAdapter.findUserById(userId);
      if (!user) return false;
      const hash = await context.password.hash(password);
      if (await context.internalAdapter.findCredentialAccount(userId)) {
        await context.internalAdapter.updatePassword(userId, hash);
      } else {
        await context.internalAdapter.createAccount({
          userId,
          providerId: 'credential',
          accountId: userId,
          password: hash,
        });
      }
      await context.internalAdapter.deleteUserSessions(userId);
      return true;
    },

    deleteUnverified: (now, signal) =>
      deleteUnverifiedAccounts({ auth, audit: deps.audit, trips: deps.trips }, now, signal),
    emailsSent: () => background.settled(),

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
    async sendTripInviteNotice(to, tripId, invite) {
      try {
        await deps.mailer.send(tripInviteEmail(to, `${config.appUrl}/trips/${String(tripId)}`, invite));
      } catch (error) {
        deps.logger.warn('trip invite email failed', { error });
      }
    },
    sendMessageReportNotice: (report, contactEmail) =>
      mailReportReviewers(report.reportId, contactEmail, (to, url) => messageReportedEmail(to, url, report)),
    sendNearbyReportNotice: (reportId, contactEmail) =>
      mailReportReviewers(reportId, contactEmail, (to, url) => nearbyAskReportedEmail(to, url, reportId)),
    async sendOwnerNearbyAskNotice(info) {
      try {
        const stopUrl = `${config.appUrl}/t/stop-ask#${linkKeys(config).sign('stop_ask', info.askId, info.nonce)}`;
        await deps.mailer.send(
          ownerNearbyAskEmail(info.ownerEmail, stopUrl, {
            areaLabel: info.areaLabel,
            recipientCount: info.recipientCount,
            requesterLabel: info.requesterLabel,
            isAuto: info.isAuto,
          }),
        );
      } catch (error) {
        deps.logger.warn('owner nearby ask email failed', { error, askId: info.askId });
      }
    },
    async sendOwnerNearbyReportNotice(info) {
      try {
        const stopUrl = `${config.appUrl}/t/stop-ask#${linkKeys(config).sign('stop_ask', info.askId, info.nonce)}`;
        await deps.mailer.send(
          ownerNearbyReportEmail(info.ownerEmail, stopUrl, {
            areaLabel: info.areaLabel,
            reason: info.reason,
          }),
        );
      } catch (error) {
        deps.logger.warn('owner nearby report email failed', { error, askId: info.askId });
      }
    },
  };

  /** Emails `contactEmail`, else every active admin, a link to the reports. Never throws. */
  async function mailReportReviewers(
    reportId: number,
    contactEmail: string | null,
    write: (to: string, url: string) => MailMessage,
  ): Promise<void> {
    try {
      let recipients: string[] = [];
      if (contactEmail) {
        recipients = [contactEmail];
      } else {
        const context = await auth.$context;
        const admins = await context.adapter.findMany<{ email: string; role: string | null; banned: boolean | null }>({
          model: 'user',
          where: [{ field: 'role', operator: 'contains', value: OWNER_ROLE }],
        });
        recipients = [
          ...new Set(
            admins.filter((u) => u.banned !== true && parseRoles(u.role).includes(OWNER_ROLE)).map((u) => u.email),
          ),
        ];
      }
      const url = `${config.appUrl}/admin/reports`;
      await Promise.all(
        recipients.map(async (to) => {
          try {
            await deps.mailer.send(write(to, url));
          } catch (error) {
            deps.logger.warn('report email failed', { error, reportId });
          }
        }),
      );
    } catch (error) {
      deps.logger.warn('report alert failed', { error, reportId });
    }
  }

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
