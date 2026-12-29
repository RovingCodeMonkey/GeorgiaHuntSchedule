/** The signed-in user as the rest of the app sees it (no tokens, no auth-library types). */
export interface Principal {
  readonly id: string;
  readonly email: string;
  readonly name: string;
  /** Better Auth's stored role list ("admin" or "admin,editor"); see domain/permissions.ts. */
  readonly role: string | null;
  readonly twoFactorEnabled: boolean;
  readonly emailVerified: boolean;
  /** A sign-in provider's photo URL, when Better Auth stored one. */
  readonly image: string | null;
}

export interface SignedInSession {
  readonly user: Principal;
  readonly sessionId: string;
  readonly createdAt: Date;
  /** When the account was made. */
  readonly accountCreatedAt: Date;
  /** This sign-in proved the authenticator app (the code step, a trusted device, or a code entered since). */
  readonly mfaVerified: boolean;
}

/** A sign-in that is over: signed out, revoked, replaced by a new password, or gone with its account. */
export interface EndedSession {
  readonly id: string;
  readonly userId: string;
}

export const SIGN_IN_PROVIDERS = ['email', 'google', 'microsoft'] as const;
export type SignInProvider = (typeof SIGN_IN_PROVIDERS)[number];

/** What the Web app needs to draw the sign-in screens (public, no secrets). */
export interface AuthPublicConfig {
  readonly enabled: boolean;
  readonly signupMode: 'invite' | 'open' | 'approval';
  readonly providers: readonly SignInProvider[];
  readonly minPasswordLength: number;
}

/**
 * An account as the user-management screen sees it.
 * - `invited`: the invitation hasn't been accepted (no password and no linked Google/Microsoft account).
 * - `pending`: self-registered while `SIGNUP_MODE=approval`; an admin approves it.
 * - `disabled`: banned by an admin (sessions were revoked).
 */
export const USER_STATUSES = ['active', 'invited', 'pending', 'disabled'] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

export interface ManagedUser {
  readonly id: string;
  readonly email: string;
  readonly name: string;
  readonly role: string | null;
  readonly status: UserStatus;
  /** Why an admin disabled the account (null unless disabled). */
  readonly disabledReason: string | null;
  readonly emailVerified: boolean;
  /** An authenticator app is set up (what staff need). */
  readonly mfaEnrolled: boolean;
  /** How they can sign in: 'password', 'google', 'microsoft'. */
  readonly signInMethods: readonly string[];
  /** ISO timestamp. */
  readonly createdAt: string;
}

/** A signed-in device, without its token or id (sessions are revoked per user, all at once). */
export interface ManagedSession {
  readonly createdAt: string;
  readonly expiresAt: string;
  readonly ipAddress: string | null;
  readonly userAgent: string | null;
}
