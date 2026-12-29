/**
 * Sign-in, sessions, roles and account flows (Better Auth), mounted at /api/auth/*.
 *
 * Policy lives here so it is enforced on the server whatever the UI does:
 * - who may create an account (`SIGNUP_MODE`): invite, open or approval;
 * - roles and permissions from `domain/permissions.ts`;
 * - staff (anyone with admin-area access) must have an authenticator app (TOTP) and a recent
 *   sign-in, also on Better Auth's own `/admin/*` endpoints; other users never need MFA;
 * - the last admin can't be demoted, banned or deleted;
 * - account events go to the audit log.
 */
import { cimd } from '@better-auth/cimd';
import { fetchClientMetadataResource } from '@better-auth/cimd/node';
import { mcp } from '@better-auth/mcp';
import type { ClientMetadataResourceFetch } from '@better-auth/oauth-provider';
import { betterAuth, type BetterAuthOptions, type User } from 'better-auth';
import { APIError, createAuthMiddleware } from 'better-auth/api';
import { admin, haveIBeenPwned, jwt, twoFactor } from 'better-auth/plugins';
import { createAccessControl, type Role } from 'better-auth/plugins/access';
import type { AuthConfig } from '../../config/env.js';
import type { EndedSession } from '../../domain/auth.js';
import {
  ASSISTANT_ACCESS_TOKEN_SECONDS,
  ASSISTANT_OAUTH_SCOPES,
  ASSISTANT_REFRESH_TOKEN_SECONDS,
  assistantIdentityOf,
} from '../../domain/assistants.js';
import type { MailMessage, Mailer } from '../../domain/mail.js';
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
import type { AuditActor, AuditStore, LimitStore, TripStore } from '../../domain/stores.js';
import { fittingUserName, userNameProblem } from '../../domain/user-names.js';
import type { BackgroundTasks } from '../../lib/background.js';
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
  readonly limits: LimitStore;
  /** Account deletion leaves every trip first, so each passes on (`handOver`) instead of going with it. */
  readonly trips: Pick<TripStore, 'leaveAll'>;
  /** Emails go out here, so no answer waits for the mail server. */
  readonly background: BackgroundTasks;
  /** Hears of every session the library deletes, whichever endpoint it came from. */
  readonly sessionEnded: (session: EndedSession) => void;
  readonly logger: Logger;
  /** Enables OAuth 2.1 + CIMD + JWT plugins for linked AI assistants (`ASSISTANTS=on`). */
  readonly assistantsEnabled?: boolean;
  /** Override CIMD network transport (tests only). */
  readonly cimdFetch?: ClientMetadataResourceFetch;
}

/** Where a person types their own name (`userNameProblem`). */
const NAME_PATHS = new Set(['/sign-up/email', '/update-user']);

export const PENDING_APPROVAL = 'pending-approval';

/** A session made by these steps proved the authenticator app (or a backup code). */
const MFA_PATHS = new Set(['/two-factor/verify-totp', '/two-factor/verify-backup-code']);
/**
 * Codes a signed-in user may try in an hour to confirm their session (the step-up after a Google
 * or Microsoft sign-in). Better Auth counts only sign-in attempts, not these.
 */
export const MFA_STEP_UP_LIMIT = { max: 10, windowMs: 60 * 60_000 } as const;

/**
 * The `prompt` of a request to link an assistant, with the question on our page always in it. The library leaves it out for
 * someone who said yes to the same assistant before, but its name is the same for everyone who uses it: on a shared computer
 * the assistant asking now can be someone else's than the one that was linked. A linked assistant renews its key without this.
 */
const alwaysAsk = (prompt: unknown): string => {
  const asked = typeof prompt === 'string' ? prompt.split(' ') : [];
  return [...new Set([...asked.filter((p) => p !== '' && p !== 'none'), 'consent'])].join(' ');
};

/** Whether the browser's own request went to this endpoint of the library (which also calls some of them itself). */
const cameFrom = (request: Request | undefined, path: string): boolean =>
  request !== undefined && new URL(request.url).pathname.endsWith(path);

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
  const { config, mailer, audit, background, logger } = deps;
  const log = logger.child({ component: 'auth' });

  const ac = createAccessControl(STATEMENTS);
  const roles: Partial<Record<RoleName, Role>> = {};
  for (const name of ROLE_NAMES) {
    const grants: Permissions = ROLES[name];
    // Better Auth wants mutable arrays; the grants are only read.
    roles[name] = ac.newRole(Object.fromEntries(Object.entries(grants).map(([r, a]) => [r, [...a]])) as never);
  }

  const deliver = async (message: MailMessage): Promise<void> => {
    try {
      await mailer.send(message);
    } catch (err) {
      // Never reveal delivery problems to the caller (it would confirm the account exists).
      log.error('email delivery failed', { error: err, subject: message.subject });
    }
  };
  /**
   * Hands an email over and returns at once: an address without an account gets none, so an answer that waited for the
   * mail server would tell the two apart by the time it takes. (Better Auth's own `/send-verification-email` waits for
   * this function even with `backgroundTasks` below.)
   */
  const send = (message: MailMessage): Promise<void> => {
    background.run('email', deliver(message));
    return Promise.resolve();
  };

  /** What a self-made account starts with, whatever its maker sent. */
  const pending = config.signupMode === 'approval';
  const newAccount = {
    role: DEFAULT_ROLE,
    banned: pending,
    banReason: pending ? PENDING_APPROVAL : null,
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
      if (action === 'user.delete' && entityId !== null) {
        await audit.recordDeletedUser({ actor, action, entity: 'user', entityId, after });
      } else {
        await audit.record({ actor, action, entity: 'user', entityId, after });
      }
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
    // Versioned secrets (newest first) when set; `secret` then only decrypts older set-ups.
    ...(config.secrets.length > 0 && { secrets: config.secrets.map((s) => ({ ...s })) }),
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
      // Signing up with an address that has an account answers exactly like a new one, so nobody can find out who has one.
      customSyntheticUser: ({ coreFields, additionalFields, id }) => ({
        ...coreFields,
        name: fittingUserName(coreFields.name, coreFields.email),
        ...additionalFields,
        ...newAccount,
        banExpires: null,
        twoFactorEnabled: false,
        id,
      }),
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
      additionalFields: {
        /**
         * When this session proved the authenticator app: made by the code step of a sign-in (or a
         * password sign-in on a device trusted after one), or confirmed later with a code. Null for
         * a Google or Microsoft sign-in until then. Staff need it for the admin area.
         */
        mfaVerifiedAt: { type: 'date', required: false, input: false },
      },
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
      backgroundTasks: {
        handler: (task) => {
          background.run('auth', task);
        },
      },
    },

    // Impersonation would blur the audit trail; admins don't set other people's passwords.
    disabledPaths: [
      '/admin/impersonate-user',
      '/admin/stop-impersonating',
      '/admin/set-user-password',
      ...(config.signupMode === 'invite' ? ['/sign-up/email'] : []),
      ...(deps.assistantsEnabled ? ['/token'] : []),
    ],

    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        if (NAME_PATHS.has(ctx.path)) {
          const { name } = (ctx.body ?? {}) as { name?: unknown };
          const problem = typeof name === 'string' ? userNameProblem(name) : null;
          if (problem !== null) throw new APIError('BAD_REQUEST', { message: problem, code: 'INVALID_NAME' });
          return;
        }
        if (ctx.path === '/delete-user') {
          // Refuse up front rather than after the confirmation email (beforeDelete checks again).
          const self = ctx.context.session ?? (await getSessionUser(ctx));
          if (self) await guardLastOwner(self.user.id);
          return;
        }
        if (MFA_PATHS.has(ctx.path)) {
          // A signed-in user confirming their session: no sign-in attempt limit applies, so count here.
          const self = ctx.context.session ?? (await getSessionUser(ctx));
          if (!self) return;
          const { max, windowMs } = MFA_STEP_UP_LIMIT;
          if ((await deps.limits.hit(`mfa-step-up:${self.user.id}`, max, windowMs)) > 0) {
            throw new APIError('TOO_MANY_REQUESTS', {
              message: 'Too many codes tried. Wait an hour and try again.',
              code: 'TOO_MANY_CODES',
            });
          }
          return;
        }
        // The library asks for the authorization once more by itself, right after a yes on our page.
        if (ctx.path === '/oauth2/authorize' && !cameFrom(ctx.request, '/oauth2/consent')) {
          const sent = (ctx.method === 'POST' ? ctx.body : ctx.query) as { prompt?: unknown } | undefined;
          const prompt = alwaysAsk(sent?.prompt);
          return { context: ctx.method === 'POST' ? { body: { prompt } } : { query: { prompt } } };
        }
        if (!ctx.path.startsWith(USER_ADMIN_PREFIX)) return;
        const session = ctx.context.session ?? (await getSessionUser(ctx));
        if (session) await assertStaffReady(session.user, session.session);
        if (LAST_ADMIN_GUARDED.has(ctx.path)) await guardLastOwnerChange(ctx.path, ctx.body as Record<string, unknown>);
      }),
      after: createAuthMiddleware(async (ctx) => {
        if (ctx.path === '/oauth2/consent' && !(ctx.context.returned instanceof Error)) {
          const body = ctx.body as { accept?: boolean; scope?: string; oauth_query?: string } | undefined;
          if (body?.accept === true) {
            const self = ctx.context.session ?? (await getSessionUser(ctx));
            const params = new URLSearchParams(body.oauth_query ?? '');
            const clientId = params.get('client_id') ?? '';
            const scopeRaw = body.scope ?? params.get('scope') ?? '';
            const scopes = scopeRaw.split(/\s+/).filter(Boolean);
            if (self && clientId) {
              const { host } = assistantIdentityOf(clientId);
              await record(ctx, 'assistant.link', self.user.id, { clientId, host, scopes });
            }
          }
          return;
        }
        // A code entered while already signed in confirms that session (a new session from the
        // sign-in code step is marked when it is created).
        if (!MFA_PATHS.has(ctx.path) || ctx.context.newSession) return;
        if (ctx.context.returned instanceof Error) return;
        const self = await getSessionUser(ctx);
        if (!self) return;
        const context = await auth.$context;
        await context.internalAdapter.updateSession(self.session.token, { mfaVerifiedAt: new Date() });
      }),
    },

    databaseHooks: {
      user: {
        create: {
          before: (user, ctx) => {
            if (!selfSignUp(ctx?.path)) return Promise.resolve();
            // Self-registered accounts never choose their own role, and a Google or Microsoft name is made to fit.
            return Promise.resolve({
              data: { ...user, name: fittingUserName(user.name, user.email), ...newAccount },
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
        // Whoever deletes it: the person themselves (`deleteUser` above) or staff.
        delete: {
          before: async (user) => {
            await deps.trips.leaveAll(user.id);
          },
          after: async (user, ctx) => {
            await record(ctx, 'user.delete', user.id, { email: user.email, role: user.role });
          },
        },
      },
      session: {
        create: {
          before: async (session, ctx) => {
            if (await provedMfa(ctx?.path, session.userId)) {
              return { data: { ...session, mfaVerifiedAt: new Date() } };
            }
            return undefined;
          },
          after: async (session, ctx) => {
            await record(ctx, 'user.sign-in', session.userId);
          },
        },
        delete: {
          after: (session) => {
            deps.sessionEnded({ id: session.id, userId: session.userId });
            return Promise.resolve();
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
      ...(config.pwnedPasswordCheck ? [haveIBeenPwned()] : []),
      ...(deps.assistantsEnabled
        ? [
            jwt({
              disableSettingJwtHeader: true,
              jwt: { issuer: config.appUrl },
            }),
            mcp({
              resource: `${config.appUrl}/mcp`,
              loginPage: '/login',
              consentPage: '/link-assistant',
              scopes: [...ASSISTANT_OAUTH_SCOPES],
              grantTypes: ['authorization_code', 'refresh_token'],
              accessTokenExpiresIn: ASSISTANT_ACCESS_TOKEN_SECONDS,
              refreshTokenExpiresIn: ASSISTANT_REFRESH_TOKEN_SECONDS,
              allowDynamicClientRegistration: false,
              allowUnauthenticatedClientRegistration: false,
            }),
            cimd({
              fetchClientMetadataResource: deps.cimdFetch ?? fetchClientMetadataResource,
              metadataProfile: 'mcp-2026-07-28',
            }),
          ]
        : []),
    ],
  } satisfies BetterAuthOptions;

  const auth = betterAuth(options);

  async function getSessionUser(ctx: { headers?: Headers | undefined }): Promise<{
    user: { id: string; role?: string | null; twoFactorEnabled?: boolean | null };
    session: { token: string; createdAt: Date; mfaVerifiedAt?: Date | null };
  } | null> {
    if (!ctx.headers) return null;
    return auth.api.getSession({ headers: ctx.headers });
  }

  /**
   * Whether a session being created proved the authenticator app: the sign-in code step, or a
   * password sign-in by an account with an authenticator app, which Better Auth's two-factor plugin
   * lets through only on a device trusted after a code (otherwise it deletes this session and asks).
   */
  async function provedMfa(path: string | undefined, userId: string): Promise<boolean> {
    if (path !== undefined && MFA_PATHS.has(path)) return true;
    if (path !== '/sign-in/email') return false;
    const context = await auth.$context;
    const user = await context.internalAdapter.findUserById(userId);
    return (user as { twoFactorEnabled?: boolean | null } | null)?.twoFactorEnabled === true;
  }

  /**
   * MFA means an authenticator app (TOTP). Only it makes Better Auth ask for a second step when
   * someone signs in with a password, so only it protects staff whose password is stolen.
   */
  function mfaEnrolled(user: { twoFactorEnabled?: boolean | null | undefined }): Promise<boolean> {
    return Promise.resolve(user.twoFactorEnabled === true);
  }

  /** Staff rules for Better Auth's own `/admin/*` endpoints (the HTTP layer checks its routes). */
  async function assertStaffReady(
    user: { id: string; role?: string | null | undefined; twoFactorEnabled?: boolean | null | undefined },
    session: { createdAt: Date; mfaVerifiedAt?: Date | null | undefined },
  ): Promise<void> {
    if (!hasPermission(user.role, ADMIN_AREA)) return; // the endpoint's own permission check refuses them
    if (Date.now() - new Date(session.createdAt).getTime() > STAFF_SESSION_MAX_AGE_MS) {
      throw new APIError('UNAUTHORIZED', { message: 'Sign in again to continue.', code: 'SESSION_EXPIRED' });
    }
    if (!(await mfaEnrolled(user))) {
      throw new APIError('FORBIDDEN', {
        message: 'Set up an authenticator app first.',
        code: 'MFA_REQUIRED',
      });
    }
    if (!session.mfaVerifiedAt) {
      throw new APIError('FORBIDDEN', {
        message: 'Enter a code from your authenticator app to continue.',
        code: 'MFA_STEP_UP',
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

/** A role value from a request body: "admin", "admin,user" or ["admin", "user"]. */
function roleList(value: unknown): string[] {
  const items = Array.isArray(value) ? value : [value];
  return items.flatMap((v) => (typeof v === 'string' ? v.split(',').map((r) => r.trim()) : []));
}

export type BetterAuthInstance = ReturnType<typeof createBetterAuth>;
