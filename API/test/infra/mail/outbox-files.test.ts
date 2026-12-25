import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { logMailer } from '../../../src/infra/mail/index.js';
import type { Logger } from '../../../src/lib/logger.js';

const logger = { warn: () => undefined } as unknown as Logger;
let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'ga-hunts-mail-'));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('the log mailer with an outbox folder', () => {
  it('writes each email to a file of its own', async () => {
    const outbox = join(dir, 'mail');
    const mailer = logMailer(logger, outbox);
    const message = { to: 'ann@example.org', subject: 'Confirm', text: 'link', html: '<p>link</p>' };
    await Promise.all([mailer.send(message), mailer.send({ ...message, to: 'bob@example.org' })]);
    const files = await readdir(outbox);
    expect(files).toHaveLength(2);
    expect(files.every((f) => f.endsWith('.json'))).toBe(true);
    const mails = await Promise.all(files.map((f) => readFile(join(outbox, f), 'utf8')));
    expect(mails.map((text) => JSON.parse(text) as unknown)).toContainEqual(message);
  });
});
