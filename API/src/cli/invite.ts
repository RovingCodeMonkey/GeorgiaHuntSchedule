/**
 * Invites a user from the command line (how the first administrator gets in):
 *   npm run user:invite -- --email you@example.org --name "Your Name"            (role: admin)
 *   npm run user:invite -- --email them@example.org --name "Them" --role user
 *
 * Needs BETTER_AUTH_SECRET (and APP_URL in production). Prints the single-use invitation link
 * and also emails it (or writes it to the log when SMTP_URL is unset). After accepting, the
 * admin must add a passkey or an authenticator app before the admin area opens.
 */
import 'dotenv/config';
import { parseArgs } from 'node:util';
import { openServices } from '../bootstrap.js';
import { loadConfig } from '../config/env.js';
import { georgiaProfile } from '../config/profiles/georgia.js';
import { isRoleName, OWNER_ROLE, ROLE_NAMES } from '../domain/permissions.js';
import { INVITE_EXPIRES_HOURS } from '../infra/auth/index.js';
import { createLogger } from '../lib/logger.js';

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      email: { type: 'string' },
      name: { type: 'string' },
      role: { type: 'string', default: OWNER_ROLE },
    },
  });
  if (!values.email || !values.name)
    throw new Error('Usage: npm run user:invite -- --email <email> --name <name> [--role admin]');
  if (!isRoleName(values.role)) throw new Error(`--role must be one of: ${ROLE_NAMES.join(', ')}`);

  const config = loadConfig();
  const logger = createLogger('warn');
  const { stores, auth } = await openServices(config, georgiaProfile, logger);
  try {
    if (!auth) throw new Error('Sign-in is off: set BETTER_AUTH_SECRET (32+ characters) first');
    const { url } = await auth.invite(
      { email: values.email, name: values.name, role: values.role },
      { headers: null, actor: { userId: null, label: 'command line', requestId: null } },
    );
    console.log(
      `Invited ${values.email} as ${values.role}. Single-use link (expires in ${String(INVITE_EXPIRES_HOURS)} hours):`,
    );
    console.log(url);
  } finally {
    await stores.close();
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
