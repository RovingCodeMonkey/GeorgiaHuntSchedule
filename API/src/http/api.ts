import { Hono } from 'hono';
import { adminRoutes } from './routes/admin/index.js';
import { answerRoutes } from './routes/answers.js';
import { assistantRoutes } from './routes/assistants.js';
import { authConfigRoutes, meRoutes } from './routes/auth.js';
import { followRoutes } from './routes/follow.js';
import { friendRoutes } from './routes/friends.js';
import { homeShortcutRoutes, phoneHomeRoutes } from './routes/home-shortcut.js';
import { inviteRoutes } from './routes/invites.js';
import { harvestStatRoutes } from './routes/harvest-stats.js';
import { huntRoutes } from './routes/hunts.js';
import { myDataRoutes } from './routes/me.js';
import { nearbyRoutes } from './routes/nearby.js';
import { countyHarvestRoutes } from './routes/county-harvest.js';
import { noticeRoutes } from './routes/notices.js';
import { planRoutes } from './routes/plans.js';
import { pushRoutes } from './routes/push.js';
import { publicLandRoutes } from './routes/public-lands.js';
import { rutRoutes } from './routes/rut.js';
import { seasonRoutes } from './routes/seasons.js';
import { statewideRoutes } from './routes/statewide.js';
import { tripFollowerRoutes } from './routes/trip-followers.js';
import { tripRoutes } from './routes/trips.js';
import type { AppEnv } from './types.js';

/**
 * Everything under /api. Built by chaining so the route types accumulate into
 * `ApiRoutes` (http/rpc.ts), which the Web client uses for end-to-end typing.
 */
export const apiRoutes = new Hono<AppEnv>()
  .route('/auth-config', authConfigRoutes)
  .route('/me', meRoutes)
  .route('/me', myDataRoutes)
  .route('/me/friends', friendRoutes)
  .route('/me/invites', inviteRoutes)
  .route('/me/assistants', assistantRoutes)
  .route('/me/notifications', pushRoutes)
  .route('/me/home-shortcut', homeShortcutRoutes)
  // Before the trips' own routes, which need a session: a phone calls it with a key.
  .route('/trips/home-shortcut', phoneHomeRoutes)
  .route('/trips', tripRoutes)
  .route('/trips', tripFollowerRoutes)
  .route('/answers', answerRoutes)
  .route('/follow', followRoutes)
  .route('/nearby', nearbyRoutes)
  .route('/hunts', huntRoutes)
  .route('/plans', planRoutes)
  .route('/public-lands', publicLandRoutes)
  .route('/statewide', statewideRoutes)
  .route('/rut', rutRoutes)
  .route('/seasons', seasonRoutes)
  .route('/county-notices', noticeRoutes)
  .route('/county-harvest', countyHarvestRoutes)
  .route('/harvest-stats', harvestStatRoutes)
  .route('/admin', adminRoutes);
