import type {
  FriendDto,
  FriendMarkDto,
  FriendMarksResponse,
  FreeDaysResponse,
  FriendsResponse,
  HuntInviteDto,
  HuntInvitesResponse,
  HuntMark,
  HuntMarkDto,
  MeResponse,
  MeUser,
  MarkView,
} from '@ga-hunts/api/rpc';
import { changeFreeDays } from '@ga-hunts/api/free-days';
import { http, HttpResponse } from 'msw';

export const INVITE_CONFIG: MeResponse['config'] = {
  enabled: true,
  signupMode: 'invite',
  providers: ['email', 'google'],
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
    mfaVerified: true,
    staff: true,
    staffSessionExpired: false,
    show_marks: ['none', 'interested', 'going'],
    remember_search: true,
    saved_search: null,
    image: null,
    notices: { friend_requests: 0, hunt_invites: 0, trip_invites: 0 },
    trip_now: null,
    phone_trips: [],
    push: null,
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
    http.get('*/api/me/profile', () =>
      HttpResponse.json({
        phone: null,
        findable_by_name: false,
        share_marks: true,
        email_notices: true,
        allow_nearby_asks: false,
        receive_nearby_asks: false,
      }),
    ),
    http.get('*/api/me/home-shortcut', () => HttpResponse.json({ shortcut: null })),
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
    days: null,
    updated_at: '2026-12-01T10:00:00.000Z',
    season_start_year: 2026,
    public_land_id: 7,
    location_type: 'WMA',
    location_name: 'Allatoona WMA',
    animal: 'Deer',
    icon: 'deer',
    weapon_type: 'Archery',
    start_date: '2026-09-12',
    end_date: '2026-10-16',
    ...overrides,
  };
}

/** A friend's mark as /api/me/friends/marks lists it (Allatoona WMA deer archery, whole hunt, unless overridden). */
export function friendMark(overrides: Partial<FriendMarkDto> & Pick<FriendMarkDto, 'user_id'>): FriendMarkDto {
  return {
    hunt_id: 1,
    status: 'going',
    days: null,
    public_land_id: 7,
    location_type: 'WMA',
    location_name: 'Allatoona WMA',
    animal: 'Deer',
    icon: 'deer',
    weapon_type: 'Archery',
    start_date: '2026-09-12',
    end_date: '2026-10-16',
    ...overrides,
  };
}

/** A hunt invite as /api/me/invites lists it (from Lee to Sam, Allatoona WMA deer archery, Oct 3–6, unless overridden). */
export function huntInvite(overrides: Partial<HuntInviteDto> = {}): HuntInviteDto {
  return {
    id: 1,
    hunt: {
      id: 1,
      season_start_year: 2026,
      public_land_id: 7,
      location_name: 'Allatoona WMA',
      animal: 'Deer',
      weapon_type: 'Archery',
      start_date: '2026-09-12',
      end_date: '2026-10-16',
    },
    from_user: { id: 'u2', name: 'Lee Woods', image: null },
    to_user: { id: 'u1', name: 'Sam Hunter', image: null },
    days: [{ from: '2026-10-03', to: '2026-10-06' }],
    note: '',
    status: 'pending',
    created_at: '2026-12-01T10:00:00.000Z',
    responded_at: null,
    ...overrides,
  };
}

/**
 * The hunt invite routes, kept in memory: `state.lists` is what GET answers; `state.sent` holds the
 * bodies POSTed and `state.answered` the "accept 1" / "decline 1" / "cancel 1" calls.
 */
export function invitesHandlers(initial: Partial<HuntInvitesResponse> = {}) {
  const state: { lists: HuntInvitesResponse; sent: unknown[]; answered: string[] } = {
    lists: { incoming: [], outgoing: [], ...initial },
    sent: [],
    answered: [],
  };
  const without = (id: number): HuntInvitesResponse => ({
    incoming: state.lists.incoming.filter((i) => i.id !== id),
    outgoing: state.lists.outgoing.filter((i) => i.id !== id),
  });
  const answer = (verb: string) => (id: number) => {
    state.answered.push(`${verb} ${String(id)}`);
    state.lists = without(id);
    return HttpResponse.json(state.lists);
  };
  const handlers = [
    http.get('*/api/me/invites', () => HttpResponse.json(state.lists)),
    http.post('*/api/me/invites', async ({ request }) => {
      state.sent.push(await request.json());
      return HttpResponse.json(state.lists);
    }),
    http.post('*/api/me/invites/:id/accept', ({ params }) => answer('accept')(Number(params.id))),
    http.post('*/api/me/invites/:id/decline', ({ params }) => answer('decline')(Number(params.id))),
    http.delete('*/api/me/invites/:id', ({ params }) => answer('cancel')(Number(params.id))),
  ];
  return { state, handlers };
}

/** GET /api/me/friends/marks: friends' marks (none unless given), whatever the season. */
export function friendMarksHandler(response: FriendMarksResponse = { friends: [], marks: [] }) {
  return http.get('*/api/me/friends/marks', () => HttpResponse.json(response));
}

/** GET /api/me/friends: these friends (none unless given), no requests. */
export function friendsHandler(friends: readonly FriendDto[] = []) {
  const response: FriendsResponse = {
    friends: friends.map((user) => ({ user, since: '2026-12-01T10:00:00.000Z' })),
    incoming: [],
    outgoing: [],
  };
  return http.get('*/api/me/friends', () => HttpResponse.json(response));
}

/**
 * The account's marks and "My marks" routes, kept in memory: `state.marks` and `state.show`
 * show what the page saved. Writes answer like the API. Friends' marks answer empty (`friendMarksHandler`),
 * and so do the trips, which My season and the plan sheet ask for (`tripHandlers` in `trips.ts` has some).
 */
export function marksHandlers(initial: readonly HuntMarkDto[] = []) {
  const state: { marks: HuntMarkDto[]; show: MarkView[] | null } = { marks: [...initial], show: null };
  const handlers = [
    friendMarksHandler(),
    http.get('*/api/trips', () => HttpResponse.json({ now: [], invites: [], coming: [], past: [] })),
    http.get('*/api/me/marks', () => HttpResponse.json({ marks: state.marks })),
    http.put('*/api/me/marks/:huntId', async ({ request, params }) => {
      const huntId = Number(params.huntId);
      const body = (await request.json()) as { status: HuntMark; days?: HuntMarkDto['days'] };
      const old = state.marks.find((m) => m.hunt_id === huntId);
      const mark = huntMark({
        hunt_id: huntId,
        status: body.status,
        // Ignored always covers the whole hunt.
        days: body.status === 'ignored' ? null : body.days === undefined ? (old?.days ?? null) : body.days,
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
      const { show_marks } = (await request.json()) as { show_marks: MarkView[] };
      state.show = show_marks;
      return HttpResponse.json({ show_marks });
    }),
  ];
  return { state, handlers };
}

/**
 * The account's free days (`GET`/`PATCH /api/me/free-days`), kept in memory as the API keeps them
 * (`changeFreeDays`). `state.patches` records each change sent; `state.fail` makes the next PATCH a 500.
 */
export function freeDaysHandlers(initial: FreeDaysResponse['days'] = [], today = '2026-12-20') {
  const state: { days: FreeDaysResponse['days']; patches: unknown[]; fail: boolean } = {
    days: [...initial],
    patches: [],
    fail: false,
  };
  const handlers = [
    http.get('*/api/me/free-days', () => HttpResponse.json({ days: state.days } satisfies FreeDaysResponse)),
    http.patch('*/api/me/free-days', async ({ request }) => {
      const patch = (await request.json()) as Parameters<typeof changeFreeDays>[1];
      state.patches.push(patch);
      if (state.fail) {
        state.fail = false;
        return HttpResponse.json({ error: { code: 'INTERNAL', message: 'boom' } }, { status: 500 });
      }
      state.days = changeFreeDays(state.days, patch, today);
      return HttpResponse.json({ days: state.days } satisfies FreeDaysResponse);
    }),
  ];
  return { state, handlers };
}
