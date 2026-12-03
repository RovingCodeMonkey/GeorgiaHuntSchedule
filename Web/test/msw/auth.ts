import type { MeResponse, MeUser } from '@ga-hunts/api/rpc';
import { http, HttpResponse } from 'msw';

export const INVITE_CONFIG: MeResponse['config'] = {
  enabled: true,
  signupMode: 'invite',
  providers: ['email', 'passkey', 'google'],
  minPasswordLength: 15,
};

export function meUser(overrides: Partial<MeUser> = {}): MeUser {
  return {
    id: 'u1',
    email: 'staff@example.org',
    name: 'Sam Staff',
    role: 'admin',
    emailVerified: true,
    twoFactorEnabled: true,
    mfaEnrolled: true,
    staff: true,
    staffSessionExpired: false,
    ...overrides,
  };
}

/** GET /api/me: signed out by default (what every public-page test needs). */
export function meHandler(response: MeResponse = { config: INVITE_CONFIG, user: null }) {
  return http.get('*/api/me', () => HttpResponse.json(response));
}

/** Better Auth's account endpoints that the account page reads. */
export function accountHandlers(user: MeUser) {
  return [
    http.get('*/api/auth/list-accounts', () =>
      HttpResponse.json([{ id: 'a1', accountId: user.id, providerId: 'credential', userId: user.id }]),
    ),
    http.get('*/api/auth/passkey/list-user-passkeys', () => HttpResponse.json([])),
    http.get('*/api/auth/list-sessions', () =>
      HttpResponse.json([
        {
          id: 's1',
          token: 't1',
          userId: user.id,
          userAgent: 'Mozilla/5.0 (Windows NT 10.0) Chrome/140.0',
          createdAt: '2026-12-01T10:00:00.000Z',
          updatedAt: '2026-12-01T10:00:00.000Z',
          expiresAt: '2026-12-08T10:00:00.000Z',
        },
      ]),
    ),
    http.get('*/api/auth/get-session', () =>
      HttpResponse.json({
        session: { id: 's1', token: 't1', userId: user.id },
        user: { id: user.id, email: user.email, name: user.name },
      }),
    ),
  ];
}
