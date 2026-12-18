/**
 * A working admin for a local site, no phone needed:
 *   npm run user:dev-admin                         (admin@localhost.test)
 *   npm run user:dev-admin -- --email me@localhost.test
 *
 * Creates the account with a printed password and an authenticator app already on; run again, it
 * resets that password and app. Sign in with the email and password, then paste the code from
 * `npm run user:totp`. Refused on a production site (NODE_ENV=production or an https APP_URL).
 */
import 'dotenv/config';
import { parseArgs } from 'node:util';
import { openServices } from '../bootstrap.js';
import { loadConfig } from '../config/env.js';
import { georgiaProfile } from '../config/profiles/georgia.js';
import { assertLocalSite, DEV_ADMIN_EMAIL, makeDevAdmin } from '../infra/auth/dev-admin.js';
import { createLogger } from '../lib/logger.js';
import { base32Encode } from '../lib/totp.js';

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { email: { type: 'string', default: DEV_ADMIN_EMAIL } } });
  const config = loadConfig();
  if (!config.auth) throw new Error('Sign-in is off: set BETTER_AUTH_SECRET (32+ characters) first');
  const site = { nodeEnv: config.nodeEnv, appUrl: config.auth.appUrl, clientIpHeader: config.auth.clientIpHeader };
  assertLocalSite(site);

  const { stores, auth } = await openServices(config, georgiaProfile, createLogger('warn'));
  try {
    if (!auth) throw new Error('Sign-in is off');
    const admin = await makeDevAdmin(auth, site, {
      email: values.email,
      actor: { userId: null, label: 'command line', requestId: null },
    });
    console.log(admin.created ? 'Created a local admin:' : 'Reset the local admin (password and authenticator app):');
    console.log(`  email     ${admin.email}`);
    console.log(`  password  ${admin.password}`);
    console.log(`  app link  ${admin.totpURI}`);
    console.log(`  app key   ${base32Encode(admin.key)}`);
    console.log(`Current code: npm run user:totp -- --email ${admin.email}`);
  } finally {
    await stores.close();
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
