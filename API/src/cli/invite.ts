/**
 * Invites users from the command line (how the first administrator gets in):
 *   npm run user:invite -- --email you@example.org --name "Your Name"            (role: admin)
 *   npm run user:invite -- --email them@example.org --name "Them" --role user
 *   npm run user:invite -- --email a@example.org --email b@example.org --role user
 *
 * Several `--email`s invite several people in one run, all with the same role. Each `--name`
 * goes with the `--email` in the same position; without one, the name is the email's part before
 * the `@`.
 *
 * Needs BETTER_AUTH_SECRET (and APP_URL in production). Prints each single-use invitation link
 * and also emails it (or writes it to the log when SMTP_URL is unset). After accepting, the
 * admin must set up an authenticator app before the admin area opens.
 */
import 'dotenv/config';
import { parseArgs } from 'node:util';
import { openServices } from '../bootstrap.js';
import { loadConfig } from '../config/env.js';
import { georgiaProfile } from '../config/profiles/georgia.js';
import { isRoleName, OWNER_ROLE, ROLE_NAMES } from '../domain/permissions.js';
import { INVITE_EXPIRES_HOURS } from '../infra/auth/index.js';
import { createLogger } from '../lib/logger.js';

const USAGE = 'Usage: npm run user:invite -- --email <email> [--name <name>] [--email …] [--role admin]';

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      email: { type: 'string', multiple: true },
      name: { type: 'string', multiple: true },
      role: { type: 'string', default: OWNER_ROLE },
    },
  });
  const emails = values.email ?? [];
  const names = values.name ?? [];
  if (emails.length === 0 || names.length > emails.length) throw new Error(USAGE);
  if (!isRoleName(values.role)) throw new Error(`--role must be one of: ${ROLE_NAMES.join(', ')}`);
  const role = values.role;

  const config = loadConfig();
  const logger = createLogger('warn');
  const { stores, auth } = await openServices(config, georgiaProfile, logger);
  try {
    if (!auth) throw new Error('Sign-in is off: set BETTER_AUTH_SECRET (32+ characters) first');
    for (const [i, email] of emails.entries()) {
      const name = names[i] ?? email.split('@')[0] ?? email;
      const { url } = await auth.invite(
        { email, name, role },
        { headers: null, actor: { userId: null, label: 'command line', requestId: null } },
      );
      console.log(`Invited ${email} as ${role}. Single-use link (expires in ${String(INVITE_EXPIRES_HOURS)} hours):`);
      console.log(url);
    }
  } finally {
    await stores.close();
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
