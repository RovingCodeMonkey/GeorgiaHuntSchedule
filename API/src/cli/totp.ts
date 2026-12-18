/**
 * Prints the current authenticator code for an account on a local site (no phone needed):
 *   npm run user:totp                              (admin@localhost.test)
 *   npm run user:totp -- --email me@localhost.test
 *
 * Reads the stored key with this checkout's BETTER_AUTH_SECRET. Refused on a production site
 * (NODE_ENV=production or an https APP_URL).
 */
import 'dotenv/config';
import { parseArgs } from 'node:util';
import { openServices } from '../bootstrap.js';
import { loadConfig } from '../config/env.js';
import { georgiaProfile } from '../config/profiles/georgia.js';
import { assertLocalSite, DEV_ADMIN_EMAIL } from '../infra/auth/dev-admin.js';
import { createLogger } from '../lib/logger.js';
import { totp } from '../lib/totp.js';

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { email: { type: 'string', default: DEV_ADMIN_EMAIL } } });
  const config = loadConfig();
  if (!config.auth) throw new Error('Sign-in is off: set BETTER_AUTH_SECRET (32+ characters) first');
  assertLocalSite({ nodeEnv: config.nodeEnv, appUrl: config.auth.appUrl });

  const { stores, auth } = await openServices(config, georgiaProfile, createLogger('warn'));
  try {
    if (!auth) throw new Error('Sign-in is off');
    const key = await auth.totpKey(values.email).catch((err: unknown) => {
      throw new Error(
        `The stored app key can't be read with this BETTER_AUTH_SECRET (it changed after set-up). ` +
          `Run npm run user:dev-admin again, or npm run user:reset-mfa -- --email ${values.email}`,
        { cause: err },
      );
    });
    if (!key) throw new Error(`${values.email} has no authenticator app (or no account)`);
    const secondsLeft = 30 - (Math.floor(Date.now() / 1000) % 30);
    console.log(`${totp(key)}  (${values.email}, changes in ${String(secondsLeft)} s)`);
  } finally {
    await stores.close();
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
