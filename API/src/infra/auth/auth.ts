/**
 * Sign-in, sessions, roles and account flows (Better Auth), mounted at /api/auth/*.
 *
 * Policy lives here so it is enforced on the server whatever the UI does:
 * - who may create an account (`SIGNUP_MODE`): invite, open or approval;
 * - roles and permissions from `domain/permissions.ts`;
 * - staff (anyone with admin-area access) must have MFA and a recent sign-in, also on
 *   Better Auth's own `/admin/*` endpoints;
 * - the last admin can't be demoted, banned or deleted;
 * - account events go to the audit log.
 */
import { passkey } from '@better-auth/passkey';
import { betterAuth, type BetterAuthOptions, type User } from 'better-auth';
import { APIError, createAuthMiddleware } from 'better-auth/api';
import { admin, haveIBeenPwned, twoFactor } from 'better-auth/plugins';
import { createAccessControl, type Role } from 'better-auth/plugins/access';
import type { AuthConfig } from '../../config/env.js';
import type { Mailer } from '../../domain/mail.js';
import {
  ADMIN_AREA,
  DEFAULT_ROLE,
  hasPermission,
  OWNER_ROLE,
  parseRoles,
  ROLE_NAMES,
  ROLES,
  STATEMENTS,
  type Permissions,
  type RoleName,
} from '../../domain/permissions.js';
import type { AuditActor, AuditStore } from '../../domain/stores.js';
import type { Logger } from '../../lib/logger.js';
import type { AuthDatabase } from '../db/index.js';
import { changeEmailConfirmation, deleteAccountEmail, resetPasswordEmail, verifyEmail } from '../mail/templates.js';

export const APP_NAME = 'Georgia Hunts';

/** Seconds. */
const SESSION_LIFETIME = 60 * 60 * 24 * 7;
const SESSION_REFRESH = 60 * 60 * 24;
/** Password, email and account deletion need a sign-in this recent. */
const FRESH_SESSION = 60 * 60;
/** Staff sessions older than this must sign in again before using the admin area. */
export const STAFF_SESSION_MAX_AGE_MS = 12 * 60 * 60 * 1000;

/** NIST SP 800-63B-4: at least 15 characters for a password used on its own; no composition rules. */
export const MIN_PASSWORD_LENGTH = 15;
export const MAX_PASSWORD_LENGTH = 128;

/** Better Auth endpoints under this prefix act on other users; staff rules apply to them. */
const USER_ADMIN_PREFIX = '/admin/';
/** Endpoints that could remove the last admin: the target user id is `body.userId`. */
const LAST_ADMIN_GUARDED = new Set(['/admin/set-role', '/admin/ban-user', '/admin/remove-user', '/admin/update-user']);

export interface AuthDeps {
  readonly config: AuthConfig;
  readonly database: AuthDatabase;
  readonly mailer: Mailer;
  readonly audit: AuditStore;
  readonly logger: Logger;
}

/** Fields safe to copy into the audit log (never tokens or secrets). */
const auditUser = (u: Partial<User> & Record<string, unknown>): Record<string, unknown> => ({
  email: u.email,
  name: u.name,
  role: u.role,
  emailVerified: u.emailVerified,
  banned: u.banned,
  banReason: u.banReason,
  twoFactorEnabled: u.twoFactorEnabled,
});

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- the inferred type carries every plugin endpoint
export function createBetterAuth(deps: AuthDeps) {
  const { config, mailer, audit, logger } = deps;
  const log = logger.child({ component: 'auth' });

  const ac = createAccessControl(STATEMENTS);
  const roles: Partial<Record<RoleName, Role>> = {};
  for (const name of ROLE_NAMES) {
    const grants: Permissions = ROLES[name];
    // Better Auth wants mutable arrays; the grants are only read.
    roles[name] = ac.newRole(Object.fromEntries(Object.entries(grants).map(([r, a]) => [r, [...a]])) as never);
  }

  const send = async (message: Parameters<Mailer['send']>[0]): Promise<void> => {
    try {
      await mailer.send(message);
    } catch (err) {
      // Never reveal delivery problems to the caller (it would confirm the account exists).
      log.error('email delivery failed', { error: err, subject: message.subject });
    }
  };

  const record = async (
    ctx: { context: { session: { user: { id: string; email: string } } | null } } | null,
    action: string,
    entityId: string | null,
    after?: unknown,
  ): Promise<void> => {
    const sessionUser = ctx?.context.session?.user;
    const actor: AuditActor = {
      userId: sessionUser?.id ?? null,
      label: sessionUser?.email ?? null,
      requestId: null,
    };
    try {
      await audit.record({ actor, action, entity: 'user', entityId, after });
    } catch (err) {
      log.error('audit write failed', { error: err, action });
    }
  };

  const selfSignUp = (path: string | undefined): boolean => path !== undefined && !path.startsWith('/admin/');

  const options = {
    appName: APP_NAME,
    baseURL: config.appUrl,
    basePath: '/api/auth',
    secret: config.secret,
    database: deps.database,
    trustedOrigins: [...config.trustedOrigins],
    telemetry: { enabled: false },

    emailAndPassword: {
      enabled: true,
      disableSignUp: config.signupMode === 'invite',
      requireEmailVerification: true,
      minPasswordLength: MIN_PASSWORD_LENGTH,
      maxPasswordLength: MAX_PASSWORD_LENGTH,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: async ({ user, token }) => {
        await send(
          resetPasswordEmail(user.email, `${config.appUrl}/reset-password?token=${encodeURIComponent(token)}`),
        );
      },
      onPasswordReset: async ({ user }) => {
        await record(null, 'user.password-reset', user.id);
      },
    },
    emailVerification: {
      sendOnSignUp: true,
      autoSignInAfterVerification: true,
      sendVerificationEmail: async ({ user, url }) => {
        await send(verifyEmail(user.email, url));
      },
    },

    user: {
      changeEmail: {
        enabled: true,
        sendChangeEmailConfirmation: async ({ user, newEmail, url }) => {
          await send(changeEmailConfirmation(user.email, newEmail, url));
        },
      },
      deleteUser: {
        enabled: true,
        sendDeleteAccountVerification: async ({ user, url }) => {
          await send(deleteAccountEmail(user.email, url));
        },
        beforeDelete: async (user) => {
          await guardLastOwner(user.id);
        },
      },
      /** Second line of defence behind `disableSignUp`: no self-made accounts while invite-only. */
      validateUserInfo: ({ user }, ctx) => {
        if (config.signupMode !== 'invite') return;
        if (ctx.path.startsWith('/admin/')) return;
        if (user.id !== undefined) return; // an existing user signing in or linking
        return { error: 'signup_disabled', errorDescription: 'Accounts are by invitation only.' };
      },
    },

    session: {
      expiresIn: SESSION_LIFETIME,
      updateAge: SESSION_REFRESH,
      freshAge: FRESH_SESSION,
    },

    account: {
      encryptOAuthTokens: true,
      accountLinking: {
        enabled: true,
        // Link only when the provider says the email is verified; no provider is trusted blindly.
        trustedProviders: [],
        allowDifferentEmails: false,
      },
    },

    socialProviders: {
      ...(config.google && {
        google: {
          clientId: config.google.clientId,
          clientSecret: config.google.clientSecret,
          disableSignUp: config.signupMode === 'invite',
          prompt: 'select_account' as const,
        },
      }),
      ...(config.microsoft && {
        microsoft: {
          clientId: config.microsoft.clientId,
          clientSecret: config.microsoft.clientSecret,
          tenantId: config.microsoft.tenantId,
          disableSignUp: config.signupMode === 'invite',
          prompt: 'select_account' as const,
        },
      }),
    },

    rateLimit: {
      enabled: true,
      storage: 'database',
      window: 60,
      max: 100,
      customRules: {
        '/sign-in/email': { window: 60, max: 5 },
        '/sign-up/email': { window: 60 * 60, max: 5 },
        '/request-password-reset': { window: 15 * 60, max: 3 },
        '/send-verification-email': { window: 15 * 60, max: 3 },
        '/reset-password': { window: 15 * 60, max: 5 },
        '/two-factor/verify-totp': { window: 60, max: 5 },
        '/two-factor/verify-backup-code': { window: 60, max: 5 },
      },
    },

    advanced: {
      useSecureCookies: config.secureCookies,
      // app.ts makes the header trustworthy (the socket address unless a trusted proxy set it);
      // with proxies listed, the forwarded chain is read from the right, skipping them.
      ipAddress: { ipAddressHeaders: [config.clientIpHeader], trustedProxies: [...config.trustedProxies] },
    },

    // Impersonation would blur the audit trail; admins don't set other people's passwords.
    disabledPaths: [
      '/admin/impersonate-user',
      '/admin/stop-impersonating',
      '/admin/set-user-password',
      ...(config.signupMode === 'invite' ? ['/sign-up/email'] : []),
    ],

    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        if (ctx.path === '/delete-user') {
          // Refuse up front rather than after the confirmation email (beforeDelete checks again).
          const self = ctx.context.session ?? (await getSessionUser(ctx));
          if (self) await guardLastOwner(self.user.id);
          return;
        }
        if (!ctx.path.startsWith(USER_ADMIN_PREFIX)) return;
        const session = ctx.context.session ?? (await getSessionUser(ctx));
        if (session) await assertStaffReady(session.user, session.session.createdAt);
        if (LAST_ADMIN_GUARDED.has(ctx.path)) await guardLastOwnerChange(ctx.path, ctx.body as Record<string, unknown>);
      }),
    },

    databaseHooks: {
      user: {
        create: {
          before: (user, ctx) => {
            if (!selfSignUp(ctx?.path)) return Promise.resolve();
            // Self-registered accounts never choose their own role.
            const pending = config.signupMode === 'approval';
            return Promise.resolve({
              data: {
                ...user,
                role: DEFAULT_ROLE,
                ...(pending && { banned: true, banReason: PENDING_APPROVAL }),
              },
            });
          },
          after: async (user, ctx) => {
            await record(ctx, selfSignUp(ctx?.path) ? 'user.register' : 'user.create', user.id, auditUser(user));
          },
        },
        update: {
          after: async (user, ctx) => {
            await record(ctx, 'user.update', user.id, auditUser(user));
          },
        },
        delete: {
          after: async (user, ctx) => {
            await record(ctx, 'user.delete', user.id, { email: user.email });
          },
        },
      },
      session: {
        create: {
          after: async (session, ctx) => {
            await record(ctx, 'user.sign-in', session.userId);
          },
        },
      },
    },

    plugins: [
      admin({
        ac,
        roles,
        defaultRole: DEFAULT_ROLE,
        adminRoles: [OWNER_ROLE],
        bannedUserMessage: 'This account is disabled or awaiting approval. Contact an administrator.',
      }),
      twoFactor({ issuer: APP_NAME, allowPasswordless: true }),
      // Every trusted origin may register and use passkeys (e.g. the dev server and the built app on
      // :3000); the browser itself refuses any origin whose host doesn't match the rpID.
      passkey({ rpID: new URL(config.appUrl).hostname, rpName: APP_NAME, origin: [...config.trustedOrigins] }),
      ...(config.pwnedPasswordCheck ? [haveIBeenPwned()] : []),
    ],
  } satisfies BetterAuthOptions;

  const auth = betterAuth(options);

  async function getSessionUser(ctx: { headers?: Headers | undefined }): Promise<{
    user: { id: string; role?: string | null; twoFactorEnabled?: boolean | null };
    session: { createdAt: Date };
  } | null> {
    if (!ctx.headers) return null;
    return auth.api.getSession({ headers: ctx.headers });
  }

  async function countPasskeys(userId: string): Promise<number> {
    const context = await auth.$context;
    return context.adapter.count({ model: 'passkey', where: [{ field: 'userId', value: userId }] });
  }

  /** MFA counts as set up with an authenticator app (TOTP) or at least one passkey. */
  async function mfaEnrolled(user: { id: string; twoFactorEnabled?: boolean | null | undefined }): Promise<boolean> {
    return user.twoFactorEnabled === true || (await countPasskeys(user.id)) > 0;
  }

  /** Staff rules for Better Auth's own `/admin/*` endpoints (the HTTP layer checks its routes). */
  async function assertStaffReady(
    user: { id: string; role?: string | null | undefined; twoFactorEnabled?: boolean | null | undefined },
    sessionCreatedAt: Date,
  ): Promise<void> {
    if (!hasPermission(user.role, ADMIN_AREA)) return; // the endpoint's own permission check refuses them
    if (Date.now() - sessionCreatedAt.getTime() > STAFF_SESSION_MAX_AGE_MS) {
      throw new APIError('UNAUTHORIZED', { message: 'Sign in again to continue.', code: 'SESSION_EXPIRED' });
    }
    if (!(await mfaEnrolled(user))) {
      throw new APIError('FORBIDDEN', {
        message: 'Set up a passkey or an authenticator app first.',
        code: 'MFA_REQUIRED',
      });
    }
  }

  async function ownerIds(): Promise<string[]> {
    const context = await auth.$context;
    const candidates = await context.adapter.findMany<{ id: string; role: string | null; banned: boolean | null }>({
      model: 'user',
      where: [{ field: 'role', operator: 'contains', value: OWNER_ROLE }],
    });
    return candidates.filter((u) => u.banned !== true && parseRoles(u.role).includes(OWNER_ROLE)).map((u) => u.id);
  }

  /** Refuses to remove the only active admin. */
  async function guardLastOwner(userId: string): Promise<void> {
    const owners = await ownerIds();
    if (owners.length === 1 && owners[0] === userId) {
      throw new APIError('CONFLICT', {
        message: 'This is the only administrator. Make someone else an administrator first.',
        code: 'LAST_ADMIN',
      });
    }
  }

  async function guardLastOwnerChange(path: string, body: Record<string, unknown>): Promise<void> {
    const userId = body.userId;
    if (typeof userId !== 'string') return;
    const keepsOwner = (() => {
      if (path === '/admin/set-role') return roleList(body.role).includes(OWNER_ROLE);
      if (path === '/admin/update-user') {
        const data = (body.data ?? {}) as Record<string, unknown>;
        if (data.banned === true) return false;
        if (data.role === undefined) return true;
        return roleList(data.role).includes(OWNER_ROLE);
      }
      return false; // ban or remove
    })();
    if (!keepsOwner) await guardLastOwner(userId);
  }

  return Object.assign(auth, { mfaEnrolled, guardLastOwner });
}

export const PENDING_APPROVAL = 'pending-approval';

/** A role value from a request body: "admin", "admin,user" or ["admin", "user"]. */
function roleList(value: unknown): string[] {
  const items = Array.isArray(value) ? value : [value];
  return items.flatMap((v) => (typeof v === 'string' ? v.split(',').map((r) => r.trim()) : []));
}

export type BetterAuthInstance = ReturnType<typeof createBetterAuth>;
