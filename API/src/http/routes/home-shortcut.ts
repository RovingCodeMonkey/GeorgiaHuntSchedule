import { Hono, type Context } from 'hono';
import { UnauthorizedError } from '../../domain/errors.js';
import { homeTokenHash, homeTokenOf, newHomeToken, type HomeShortcut } from '../../domain/home-shortcut.js';
import { authOrNotFound, requireSession } from '../middleware/auth.js';
import { byAddress, rateLimit } from '../middleware/rate-limit.js';
import type { AppEnv } from '../types.js';

export interface HomeShortcutDto {
  readonly created_at: string;
  /** When the phone last got through (ISO timestamp); null until it does. */
  readonly last_used_at: string | null;
}

export interface HomeShortcutResponse {
  readonly shortcut: HomeShortcutDto | null;
}

/** The only answer that ever holds the key. */
export interface NewHomeShortcutResponse {
  readonly shortcut: HomeShortcutDto;
  readonly token: string;
}

/** The same whatever it did: whoever finds a key must not learn from it whether its owner is out. */
export interface PhoneHomeResponse {
  readonly received: true;
}

const dtoOf = (s: HomeShortcut): HomeShortcutDto => ({ created_at: s.createdAt, last_used_at: s.lastUsedAt });

const changes = rateLimit({
  max: 20,
  windowMs: 10 * 60_000,
  message: 'Too many changes in a short time. Wait a few minutes and try again.',
});

/**
 * The key with which the user's phone says that it got home (`domain/home-shortcut.ts`), one a user, under
 * /api/me/home-shortcut (401 signed out). Personal data, so not audited.
 *
 * GET    / → { shortcut }: when it was made and last used, never the key; null while it is off
 * POST   / → { shortcut, token }: turns it on, or makes a new key in place of the old one. The key is in no later answer
 * DELETE / → { shortcut: null }
 */
export const homeShortcutRoutes = new Hono<AppEnv>()
  .use(async (c, next) => {
    c.header('Cache-Control', 'no-store');
    await next();
  })
  .use(requireSession)
  .get('/', async (c) => {
    const shortcut = await c.var.deps.stores.homeShortcuts.of(c.var.session.user.id);
    return c.json<HomeShortcutResponse>({ shortcut: shortcut && dtoOf(shortcut) });
  })
  .post('/', changes, async (c) => {
    const token = newHomeToken();
    const { homeShortcuts } = c.var.deps.stores;
    const shortcut = await homeShortcuts.replace(c.var.session.user.id, homeTokenHash(token), new Date());
    return c.json<NewHomeShortcutResponse>({ shortcut: dtoOf(shortcut), token }, 201);
  })
  .delete('/', changes, async (c) => {
    await c.var.deps.stores.homeShortcuts.remove(c.var.session.user.id);
    return c.json<HomeShortcutResponse>({ shortcut: null });
  });

const tooMany = 'Too many tries in a short time. Wait a few minutes.';
/** Phones of one mobile network can share an address. */
const perAddress = rateLimit({ max: 60, windowMs: 10 * 60_000, key: byAddress, message: tooMany });
/** A phone that drops off the Wi-Fi and back calls a few times. */
const perKey = rateLimit({
  max: 20,
  windowMs: 10 * 60_000,
  key: (c) => `home:${homeTokenHash(tokenOf(c))}`,
  message: tooMany,
});

/** One answer for a key that is missing, misspelled, replaced or turned off. */
const refused = (): UnauthorizedError =>
  new UnauthorizedError('This key doesn’t work. Make a new one on your account page and put it in your phone.');

function tokenOf(c: Context<AppEnv>): string {
  const token = homeTokenOf(c.req.header('authorization'));
  if (token === null) throw refused();
  return token;
}

/**
 * Someone's phone got home by itself: no session and no origin, only its key in a header, never in the address, which logs
 * and browsers keep.
 *
 * POST /api/trips/home-shortcut   Authorization: Bearer gahome_… → { received: true }, any body or none
 */
export const phoneHomeRoutes = new Hono<AppEnv>()
  .use(async (c, next) => {
    c.header('Cache-Control', 'no-store');
    await next();
  })
  .post('/', perAddress, perKey, async (c) => {
    authOrNotFound(c);
    const effects = await c.var.deps.stores.homeShortcuts.arrived(homeTokenHash(tokenOf(c)), new Date());
    if (effects === null) throw refused();
    // Whoever watches the trip sees it at once, as when someone taps "I'm home safe".
    for (const e of effects) if (e.move === 'home') c.var.deps.tripLive?.broadcastNews(e.tripId, e.rev);
    c.var.log.info('a phone got home', { moves: effects.map((e) => e.move) });
    return c.json<PhoneHomeResponse>({ received: true });
  });
