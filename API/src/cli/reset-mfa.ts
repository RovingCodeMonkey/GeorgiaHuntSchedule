/**
 * The way back into the admin area after a lost phone or a changed BETTER_AUTH_SECRET:
 *   npm run user:reset-mfa -- --email you@example.org
 *
 * Removes the account's authenticator app and backup codes, signs out every session and forgets
 * trusted devices; the next sign-in sets the app up again. Written to the audit log
 * (`user.reset-mfa`). Works in production: whoever can run commands on the server already holds
 * the database and the secret (the same trust as `user:invite`).
 */
import 'dotenv/config';
import { parseArgs } from 'node:util';
import { openServices } from '../bootstrap.js';
import { loadConfig } from '../config/env.js';
import { georgiaProfile } from '../config/profiles/georgia.js';
import { createLogger } from '../lib/logger.js';

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { email: { type: 'string' } } });
  if (!values.email) throw new Error('Usage: npm run user:reset-mfa -- --email <email>');

  const config = loadConfig();
  const { stores, auth } = await openServices(config, georgiaProfile, createLogger('warn'));
  try {
    if (!auth) throw new Error('Sign-in is off: set BETTER_AUTH_SECRET (32+ characters) first');
    const userId = await auth.resetMfa(values.email, {
      actor: { userId: null, label: 'command line', requestId: null },
    });
    if (!userId) throw new Error(`No account has the email ${values.email}`);
    console.log(
      `Reset ${values.email}: authenticator app removed and signed out everywhere. ` +
        'The next sign-in sets up the app again.',
    );
  } finally {
    await stores.close();
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
