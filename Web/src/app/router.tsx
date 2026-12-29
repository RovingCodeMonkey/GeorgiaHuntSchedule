import type { QueryClient } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRouteWithContext,
  createRoute,
  createRouter,
  lazyRouteComponent,
  notFound,
  Outlet,
  redirect,
} from '@tanstack/react-router';
import { areaPath, harvestPath, searchPath } from '@ga-hunts/api/addresses';
import { Fragment, type JSX } from 'react';
import { z } from 'zod';
import type { LAND_HOG_STATUSES } from '../admin/feral-hogs';
import type { OutlineState } from '../admin/outline';
import { meQuery, usePageUserId, type MeUser } from '../auth/session';
import { areaSearchSchema } from '../area/schema';
import { harvestSchema } from '../harvest/schema';
import { RESULTS_LIST_ID, SearchPage } from '../pages/SearchPage';
import { searchSchema } from '../search/schema';
import { useUiStore } from '../state/ui';
import { SEARCH_LINK, STATE } from './addresses';
import { ErrorScreen } from './ErrorScreen';
import { Root } from './Root';
import { NotFoundScreen, PendingScreen } from './RouteFallbacks';

/** Given to every route's `beforeLoad` (set by `App` on the RouterProvider). */
export interface RouterContext {
  readonly queryClient: QueryClient;
}

const rootRoute = createRootRouteWithContext<RouterContext>()({ component: Root, errorComponent: ErrorScreen });

/** An address with the query and hash of the one it replaces. */
const withQuery = (path: string, { searchStr, hash }: { readonly searchStr: string; readonly hash: string }): string =>
  `${path}${searchStr}${hash === '' ? '' : `#${hash}`}`;

/**
 * The public hunt pages of one state, under `/hunt/georgia`. A name we have no state for is "not found". Other states
 * and other kinds of trip can have addresses beside these later.
 */
const stateRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/hunt/$state',
  beforeLoad: ({ location, params }) => {
    if (params.state === STATE) return;
    if (params.state.toLowerCase() !== STATE) throw notFound();
    // "/hunt/Georgia/harvest", typed by hand.
    const rest = location.pathname.split('/').slice(3);
    throw redirect({ href: withQuery([searchPath(STATE), ...rest].join('/'), location) });
  },
  component: Outlet,
});

/** The search page. Its URL search params are the filter state, validated by `searchSchema`. */
const searchRoute = createRoute({
  getParentRoute: () => stateRoute,
  path: '/',
  validateSearch: searchSchema,
  component: SearchPage,
});

/**
 * DNR check-in results, season by season (lazy: search users never download it). Its URL search
 * params are the filter state, validated by `harvestSchema`.
 */
const harvestRoute = createRoute({
  getParentRoute: () => stateRoute,
  path: '/harvest',
  validateSearch: harvestSchema,
  component: lazyRouteComponent(() => import('../pages/HarvestPage'), 'HarvestPage'),
});

/**
 * One public land: map, seasons timeline and list, harvest by season, booklet notes (lazy). Its
 * URL search params (hunt year, tab) are validated by `areaSearchSchema`. `$area` is the land's number and name
 * (`8-allatoona-wma`): only the number finds the land.
 */
const areaRoute = createRoute({
  getParentRoute: () => stateRoute,
  path: '/area/$area',
  validateSearch: areaSearchSchema,
  component: lazyRouteComponent(() => import('../pages/AreaPage'), 'AreaPage'),
});

/** The animals with a season page, and every area A to Z (lazy). */
const seasonsRoute = createRoute({
  getParentRoute: () => stateRoute,
  path: '/seasons',
  component: lazyRouteComponent(() => import('../pages/SeasonsPage'), 'SeasonsPage'),
});

/** One animal's season (lazy): statewide or zone dates, and every public area's. */
const seasonRoute = createRoute({
  getParentRoute: () => stateRoute,
  path: '/seasons/$animal',
  validateSearch: z.object({
    /** Hunt year; absent = the latest. */
    season: z.number().int().min(1900).max(2200).optional().catch(undefined),
  }),
  component: lazyRouteComponent(() => import('../pages/SeasonPage'), 'SeasonPage'),
});

// ----- Old addresses ----------------------------------------------------------------------------

// The addresses from before `/hunt/<state>`. The server redirects them too (`API/src/http/web.ts`), but the installed
// app answers from its offline copy and never asks it.

const homeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  beforeLoad: ({ location }) => {
    throw redirect({ href: withQuery(searchPath(STATE), location) });
  },
});

const oldHarvestRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/harvest',
  beforeLoad: ({ location }) => {
    throw redirect({ href: withQuery(harvestPath(STATE), location) });
  },
});

const oldAreaRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/area/$area',
  beforeLoad: ({ location, params }) => {
    throw redirect({ href: withQuery(areaPath(STATE, encodeURIComponent(params.area)), location) });
  },
});

// ----- Signed-out pages (lazy: public visitors never download them) ----------------------------

const optionalText = z.string().max(2000).optional().catch(undefined);

const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/login',
  validateSearch: z.object({
    /** Path to return to after signing in (checked by `safeRedirect`). */
    redirect: optionalText,
    /** OAuth callback error code. */
    error: optionalText,
    /** Shown after a password was set or an email confirmed. */
    notice: z.enum(['password-set', 'verified', 'expired', 'signed-out']).optional().catch(undefined),
  }),
  component: lazyRouteComponent(() => import('../pages/auth/LoginPage'), 'LoginPage'),
});

const forgotPasswordRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/forgot-password',
  component: lazyRouteComponent(() => import('../pages/auth/ForgotPasswordPage'), 'ForgotPasswordPage'),
});

const tokenSearch = z.object({ token: optionalText, error: optionalText });

const resetPasswordRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/reset-password',
  validateSearch: tokenSearch,
  component: lazyRouteComponent(() => import('../pages/auth/SetPasswordPage'), 'ResetPasswordPage'),
});

const acceptInviteRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/accept-invite',
  validateSearch: tokenSearch,
  component: lazyRouteComponent(() => import('../pages/auth/SetPasswordPage'), 'AcceptInvitePage'),
});

/** Self-registration: the page itself leads to sign-in when the server's SIGNUP_MODE doesn't allow it. */
const registerRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/register',
  /** As at `/login`: the path to return to (checked by `safeRedirect`). */
  validateSearch: z.object({ redirect: optionalText }),
  component: lazyRouteComponent(() => import('../pages/auth/RegisterPage'), 'RegisterPage'),
});

/** "Are you back?" answered from its email, without signing in: the key is in the hash. */
const answerRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/t/answer',
  component: lazyRouteComponent(() => import('../pages/trips/AnswerPage'), 'AnswerPage'),
});

/** Stateless hunt plan review page (`/plan?p=<code>`): public to read, sign-in required to save. */
const planRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/plan',
  validateSearch: z.object({
    p: z.string().max(5000).optional().catch(undefined),
  }),
  component: lazyRouteComponent(() => import('../pages/PlanPage'), 'PlanPage'),
});

/** Someone's trip, for whoever they sent the private link to: the key is in the hash. */
const followRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/t',
  component: lazyRouteComponent(() => import('../pages/trips/FollowPage'), 'FollowPage'),
});

/** "Stop these emails" from an email to someone following a trip. */
const stopEmailsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/t/stop',
  component: lazyRouteComponent(() => import('../pages/trips/StopEmailsPage'), 'StopEmailsPage'),
});

/** Stop an active nearby ask from the overdue person's owner email link (signed key in hash). */
const stopAskRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/t/stop-ask',
  component: lazyRouteComponent(() => import('../pages/trips/StopAskPage'), 'StopAskPage'),
});

// ----- Signed-in pages -------------------------------------------------------------------------

/**
 * A trip's page, or the list, opens from the phone's own copies when the site can't say who is signed in. `user` is null then:
 * the pages under it must not need one. Null when it has to wait for the site.
 */
async function openTripWithoutSession(
  queryClient: QueryClient,
  pathname: string,
): Promise<{ user: MeUser | null } | null> {
  if (!useUiStore.getState().tripsOnPhone || !/^\/trips(?:\/\d+)?\/?$/.test(pathname)) return null;
  try {
    const { openWithoutSession } = await import('../trips/copies');
    return await openWithoutSession(queryClient);
  } catch {
    // Its file is gone after a release: the page opens as it does with signal.
    return null;
  }
}

/**
 * What is typed, ticked or open on a signed-in page is one user's: the page starts anew when it becomes someone else's. Not
 * when the site confirms the user whose copies on the phone it opened from.
 */
function SignedInPages(): JSX.Element {
  return (
    <Fragment key={usePageUserId()}>
      <Outlet />
    </Fragment>
  );
}

/** Pathless layout: everything under it needs a session (else → /login?redirect=…). */
const signedInRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: 'signed-in',
  beforeLoad: async ({ context, location }): Promise<{ user: MeUser | null }> => {
    const opened = await openTripWithoutSession(context.queryClient, location.pathname);
    if (opened) return opened;
    const me = await context.queryClient.query(meQuery);
    if (!me.user) throw redirect({ to: '/login', search: { redirect: location.href } });
    return { user: me.user };
  },
  component: SignedInPages,
});

/** "Have you seen Sam?" page for an opted-in nearby hunter (signed in, lazy). */
const seenRoute = createRoute({
  getParentRoute: () => signedInRoute,
  path: '/trips/seen/$askId',
  component: lazyRouteComponent(() => import('../pages/trips/SeenPage'), 'SeenPage'),
});

const accountRoute = createRoute({
  getParentRoute: () => signedInRoute,
  path: '/account',
  validateSearch: z.object({
    /** The admin area sent the user here: to set up MFA (`required`) or to enter a code for this sign-in (`verify`). */
    mfa: z.enum(['required', 'verify']).optional().catch(undefined),
  }),
  component: lazyRouteComponent(() => import('../pages/account/AccountPage'), 'AccountPage'),
});

/** OAuth 2.1 consent page for linking an AI assistant (lazy, behind sign-in). */
const linkAssistantRoute = createRoute({
  getParentRoute: () => signedInRoute,
  path: '/link-assistant',
  component: lazyRouteComponent(() => import('../pages/LinkAssistantPage'), 'LinkAssistantPage'),
});

/** The user's trips: on now, coming up, past. Personal, behind sign-in like every route here. */
const tripsRoute = createRoute({
  getParentRoute: () => signedInRoute,
  path: '/trips',
  component: lazyRouteComponent(() => import('../pages/trips/TripsPage'), 'TripsPage'),
});

const tripHuntIds = z
  .union([z.coerce.number().int().positive(), z.array(z.coerce.number().int().positive())])
  .transform((value) => [...new Set(Array.isArray(value) ? value : [value])].slice(0, 60))
  .optional()
  .catch(undefined);

/** New trip: tick Going hunts and free days. `hunt` ticks one or more hunts (from a hunt or saved plan). */
const newTripRoute = createRoute({
  getParentRoute: () => signedInRoute,
  path: '/trips/new',
  validateSearch: z.object({ hunt: tripHuntIds }),
  component: lazyRouteComponent(() => import('../pages/trips/NewTripPage'), 'NewTripPage'),
});

/**
 * One trip: its map and plan. `add=pin` opens "Add a pin" (New trip's "Somewhere else"), `add=stay` the same for the
 * user's own place to stay. `tab` and `save=photos` ("Save photos") are where notifications and emails lead.
 */
const tripRoute = createRoute({
  getParentRoute: () => signedInRoute,
  path: '/trips/$tripId',
  validateSearch: z.object({
    add: z.enum(['pin', 'stay']).optional().catch(undefined),
    tab: z.enum(['plan', 'messages', 'people']).optional().catch(undefined),
    save: z.enum(['photos']).optional().catch(undefined),
  }),
  component: lazyRouteComponent(() => import('../pages/trips/TripPage'), 'TripPage'),
});

/** Find people, answer friend requests and see friends. */
const friendsRoute = createRoute({
  getParentRoute: () => signedInRoute,
  path: '/friends',
  component: lazyRouteComponent(() => import('../pages/FriendsPage'), 'FriendsPage'),
});

/**
 * The admin area: staff only, with MFA and a recent sign-in. These checks only steer the UI;
 * every admin API request is checked again on the server.
 */
const adminRoute = createRoute({
  getParentRoute: () => signedInRoute,
  path: '/admin',
  beforeLoad: ({ context, location }) => {
    const { user } = context;
    if (!user?.staff) throw redirect(SEARCH_LINK);
    if (user.staffSessionExpired)
      throw redirect({ to: '/login', search: { redirect: location.href, notice: 'expired' } });
    if (!user.mfaEnrolled) throw redirect({ to: '/account', search: { mfa: 'required' } });
    // Signed in with Google or Microsoft: this sign-in hasn't used the authenticator app yet.
    if (!user.mfaVerified) throw redirect({ to: '/account', search: { mfa: 'verify' } });
  },
  component: lazyRouteComponent(() => import('../pages/admin/AdminLayout'), 'AdminLayout'),
});

const adminHomeRoute = createRoute({
  getParentRoute: () => adminRoute,
  path: '/',
  component: lazyRouteComponent(() => import('../pages/admin/AdminHome'), 'AdminHome'),
});

const page = z.coerce.number().int().min(1).optional().catch(undefined);

const adminHuntsRoute = createRoute({
  getParentRoute: () => adminRoute,
  path: '/hunts',
  validateSearch: z.object({
    season: z.coerce.number().int().optional().catch(undefined),
    q: z.string().max(200).optional().catch(undefined),
    origin: z.enum(['import', 'manual', 'hog-rule', 'corps-rule']).optional().catch(undefined),
    /** Only staff rows with newer booklet data waiting for a decision. */
    pending: z.boolean().optional().catch(undefined),
    page,
  }),
  component: lazyRouteComponent(() => import('../pages/admin/hunts/HuntsPage'), 'HuntsPage'),
});

const adminHuntNewRoute = createRoute({
  getParentRoute: () => adminRoute,
  path: '/hunts/new',
  component: lazyRouteComponent(() => import('../pages/admin/hunts/HuntEditPage'), 'HuntNewPage'),
});

const adminHuntRoute = createRoute({
  getParentRoute: () => adminRoute,
  path: '/hunts/$huntId',
  component: lazyRouteComponent(() => import('../pages/admin/hunts/HuntEditPage'), 'HuntEditPage'),
});

const adminLookupsRoute = createRoute({
  getParentRoute: () => adminRoute,
  path: '/lookups',
  validateSearch: z.object({
    kind: z.enum(['animal', 'weapon', 'county', 'zone']).optional().catch(undefined),
  }),
  component: lazyRouteComponent(() => import('../pages/admin/LookupsPage'), 'LookupsPage'),
});

// The lands list's filters by name, so that a visitor's first load holds none of `admin/`. A missing or extra name
// doesn't compile.
const OUTLINES = {
  published: 'published',
  guessed: 'guessed',
  derived: 'derived',
  staff: 'staff',
  none: 'none',
} as const satisfies {
  [K in OutlineState]: K;
};
const HOGS = { yes: 'yes', evidence: 'evidence', no: 'no', unknown: 'unknown' } as const satisfies {
  [K in (typeof LAND_HOG_STATUSES)[number]]: K;
};

const adminLandsRoute = createRoute({
  getParentRoute: () => adminRoute,
  path: '/public-lands',
  validateSearch: z.object({
    q: z.string().max(200).optional().catch(undefined),
    outline: z.enum(OUTLINES).optional().catch(undefined),
    hogs: z.enum(HOGS).optional().catch(undefined),
  }),
  component: lazyRouteComponent(() => import('../pages/admin/lands/PublicLandsPage'), 'PublicLandsPage'),
});

const adminLandNewRoute = createRoute({
  getParentRoute: () => adminRoute,
  path: '/public-lands/new',
  component: lazyRouteComponent(() => import('../pages/admin/lands/PublicLandEditPage'), 'PublicLandNewPage'),
});

const adminLandChangesRoute = createRoute({
  getParentRoute: () => adminRoute,
  path: '/public-lands/changes',
  validateSearch: z.object({
    /** Only the latest hunt year's flags found by the import: the yearly review. */
    review: z.boolean().optional().catch(undefined),
  }),
  component: lazyRouteComponent(() => import('../pages/admin/lands/LandChangesPage'), 'LandChangesPage'),
});

const adminLandRoute = createRoute({
  getParentRoute: () => adminRoute,
  path: '/public-lands/$landId',
  component: lazyRouteComponent(() => import('../pages/admin/lands/PublicLandEditPage'), 'PublicLandEditPage'),
});

const adminImportsRoute = createRoute({
  getParentRoute: () => adminRoute,
  path: '/imports',
  component: lazyRouteComponent(() => import('../pages/admin/ImportsPage'), 'ImportsPage'),
});

const adminDataRoute = createRoute({
  getParentRoute: () => adminRoute,
  path: '/data',
  component: lazyRouteComponent(() => import('../pages/admin/data/DataSourcesPage'), 'DataSourcesPage'),
});

const adminDataSourceRoute = createRoute({
  getParentRoute: () => adminRoute,
  path: '/data/$key',
  component: lazyRouteComponent(() => import('../pages/admin/data/SourcePage'), 'SourcePage'),
});

const adminDataFormRoute = createRoute({
  getParentRoute: () => adminRoute,
  path: '/data/$key/edit',
  validateSearch: z.object({
    /** Start from this load of the source (a PDF read staged with cells left to type). */
    load: z.coerce.number().int().positive().optional().catch(undefined),
  }),
  component: lazyRouteComponent(() => import('../pages/admin/data/SourceFormPage'), 'SourceFormPage'),
});

const adminDataLoadRoute = createRoute({
  getParentRoute: () => adminRoute,
  path: '/data/loads/$loadId',
  component: lazyRouteComponent(() => import('../pages/admin/data/LoadPage'), 'LoadPage'),
});

const adminUsersRoute = createRoute({
  getParentRoute: () => adminRoute,
  path: '/users',
  component: lazyRouteComponent(() => import('../pages/admin/UsersPage'), 'UsersPage'),
});

const adminReportsRoute = createRoute({
  getParentRoute: () => adminRoute,
  path: '/reports',
  component: lazyRouteComponent(() => import('../pages/admin/ReportsPage'), 'ReportsPage'),
});

const adminAuditRoute = createRoute({
  getParentRoute: () => adminRoute,
  path: '/audit',
  validateSearch: z.object({
    entity: z.string().max(50).optional().catch(undefined),
    entity_id: z.string().max(100).optional().catch(undefined),
    page,
  }),
  component: lazyRouteComponent(() => import('../pages/admin/AuditPage'), 'AuditPage'),
});

const assistantGuideRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/ai-assistant',
  component: lazyRouteComponent(() => import('../pages/AssistantGuidePage'), 'AssistantGuidePage'),
});

// What the site is, what it keeps about people, and its rules (lazy, one file for the three).
const aboutRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/about',
  component: lazyRouteComponent(() => import('../pages/SitePages'), 'AboutPage'),
});
const privacyRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/privacy',
  component: lazyRouteComponent(() => import('../pages/SitePages'), 'PrivacyPage'),
});
const termsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/terms',
  component: lazyRouteComponent(() => import('../pages/SitePages'), 'TermsPage'),
});

/** What each part of the site does, and common questions (lazy). The hash names a section or a question. */
const helpRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/help',
  component: lazyRouteComponent(() => import('../pages/HelpPage'), 'HelpPage'),
});

const routeTree = rootRoute.addChildren([
  homeRoute,
  stateRoute.addChildren([searchRoute, harvestRoute, seasonsRoute, seasonRoute, areaRoute]),
  oldHarvestRoute,
  oldAreaRoute,
  assistantGuideRoute,
  aboutRoute,
  privacyRoute,
  termsRoute,
  helpRoute,
  loginRoute,
  forgotPasswordRoute,
  resetPasswordRoute,
  acceptInviteRoute,
  registerRoute,
  followRoute,
  answerRoute,
  planRoute,
  stopEmailsRoute,
  stopAskRoute,
  signedInRoute.addChildren([
    accountRoute,
    linkAssistantRoute,
    tripsRoute,
    newTripRoute,
    tripRoute,
    seenRoute,
    friendsRoute,
    adminRoute.addChildren([
      adminHomeRoute,
      adminHuntsRoute,
      adminHuntNewRoute,
      adminHuntRoute,
      adminLookupsRoute,
      adminLandsRoute,
      adminLandNewRoute,
      adminLandChangesRoute,
      adminLandRoute,
      adminImportsRoute,
      adminDataRoute,
      adminDataSourceRoute,
      adminDataFormRoute,
      adminDataLoadRoute,
      adminUsersRoute,
      adminReportsRoute,
      adminAuditRoute,
    ]),
  ]),
]);

/** `initialUrl` gives tests an in-memory history; the app uses the browser's. */
export function createAppRouter(initialUrl?: string): ReturnType<typeof createRouter<typeof routeTree>> {
  return createRouter({
    routeTree,
    // The real query client is passed by `App` on the RouterProvider.
    context: { queryClient: undefined as unknown as QueryClient },
    ...(initialUrl ? { history: createMemoryHistory({ initialEntries: [initialUrl] }) } : {}),
    scrollRestoration: true,
    // A lazy page (or a sign-in check) taking over a second shows a loader instead of the old page.
    defaultPendingComponent: PendingScreen,
    // Unknown addresses anywhere in the tree, including under /admin.
    defaultNotFoundComponent: NotFoundScreen,
    // New results start at the top, in the window and in the split view's own list.
    scrollToTopSelectors: [`#${RESULTS_LIST_ID}`],
  });
}

/** Fetches the code of the page the address asks for, before the app is first drawn. A failure is the router's to show. */
export async function loadFirstPage(router: ReturnType<typeof createAppRouter>): Promise<void> {
  const { pathname, search } = router.latestLocation;
  await Promise.allSettled(
    router.matchRoutes(pathname, search).map(async ({ routeId }) => {
      await router.loadRouteChunk(router.routesById[routeId]);
    }),
  );
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
}
