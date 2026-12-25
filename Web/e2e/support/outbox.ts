import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect } from '@playwright/test';
import { ADMIN_E2E_OUTBOX } from './admin-env';

/** The links in the messages sent to `email`, oldest first (the staff server writes each message to a file). */
function linksTo(email: string): string[] {
  if (!existsSync(ADMIN_E2E_OUTBOX)) return [];
  return readdirSync(ADMIN_E2E_OUTBOX)
    .filter((file) => file.endsWith('.json'))
    .map((file) => {
      const [at = 0, n = 0] = file.replace('.json', '').split('-').map(Number);
      return { file, at, n };
    })
    .sort((a, b) => a.at - b.at || a.n - b.n)
    .map(({ file }) => JSON.parse(readFileSync(join(ADMIN_E2E_OUTBOX, file), 'utf8')) as { to: string; text: string })
    .filter((message) => message.to === email)
    .flatMap((message) => /https?:\/\/\S+/.exec(message.text)?.[0] ?? []);
}

/** The link in the newest message to `email`, once `count` have arrived (two sent in one second hold the same link). */
export async function emailedLink(email: string, count = 1): Promise<string> {
  await expect.poll(() => linksTo(email).length).toBe(count);
  const link = linksTo(email).at(-1);
  if (link === undefined) throw new Error(`no link was sent to ${email}`);
  return link;
}
