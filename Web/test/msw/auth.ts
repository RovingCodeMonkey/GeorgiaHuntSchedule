import type {
  FriendMarksResponse,
  HuntFilterChoice,
  HuntMark,
  HuntMarkDto,
  MeResponse,
  MeUser,
} from '@ga-hunts/api/rpc';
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
    hunt_filter: 'all',
    image: null,
    notices: { friend_requests: 0 },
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
    http.get('*/api/me/profile', () =>
      HttpResponse.json({ phone: null, findable_by_name: false, share_marks: true, email_notices: true }),
    ),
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

/** A mark as GET /api/me/marks lists it (Allatoona WMA deer archery unless overridden). */
export function huntMark(overrides: Partial<HuntMarkDto> = {}): HuntMarkDto {
  return {
    hunt_id: 1,
    status: 'going',
    from: null,
    to: null,
    updated_at: '2026-12-01T10:00:00.000Z',
    season_start_year: 2026,
    public_land_id: 7,
    location_name: 'Allatoona WMA',
    animal: 'Deer',
    weapon_type: 'Archery',
    ...overrides,
  };
}

/** GET /api/me/friends/marks: friends' marks (none unless given), whatever the season. */
export function friendMarksHandler(response: FriendMarksResponse = { friends: [], marks: [] }) {
  return http.get('*/api/me/friends/marks', () => HttpResponse.json(response));
}

/**
 * The account's marks and "Show hunts" routes, kept in memory: `state.marks` and `state.filter`
 * show what the page saved. Writes answer like the API. Friends' marks answer empty (`friendMarksHandler`).
 */
export function marksHandlers(initial: readonly HuntMarkDto[] = []) {
  const state: { marks: HuntMarkDto[]; filter: HuntFilterChoice | null } = { marks: [...initial], filter: null };
  const handlers = [
    friendMarksHandler(),
    http.get('*/api/me/marks', () => HttpResponse.json({ marks: state.marks })),
    http.put('*/api/me/marks/:huntId', async ({ request, params }) => {
      const huntId = Number(params.huntId);
      const body = (await request.json()) as { status: HuntMark; from?: string | null; to?: string | null };
      const old = state.marks.find((m) => m.hunt_id === huntId);
      const mark = huntMark({
        hunt_id: huntId,
        status: body.status,
        from: body.from === undefined ? (old?.from ?? null) : body.from,
        to: body.to === undefined ? (old?.to ?? null) : body.to,
      });
      state.marks = [mark, ...state.marks.filter((m) => m.hunt_id !== huntId)];
      return HttpResponse.json(mark);
    }),
    http.delete('*/api/me/marks/:huntId', ({ params }) => {
      const huntId = Number(params.huntId);
      const cleared = state.marks.some((m) => m.hunt_id === huntId);
      state.marks = state.marks.filter((m) => m.hunt_id !== huntId);
      return HttpResponse.json({ cleared });
    }),
    http.put('*/api/me/settings', async ({ request }) => {
      const { hunt_filter } = (await request.json()) as { hunt_filter: HuntFilterChoice };
      state.filter = hunt_filter;
      return HttpResponse.json({ hunt_filter });
    }),
  ];
  return { state, handlers };
}
