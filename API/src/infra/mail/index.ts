import { mkdir, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import nodemailer from 'nodemailer';
import type { AuthConfig } from '../../config/env.js';
import type { MailMessage, Mailer } from '../../domain/mail.js';
import type { Logger } from '../../lib/logger.js';

/**
 * SMTP when `SMTP_URL` is set; otherwise (development only, enforced by `loadConfig`) each
 * email is written to the log so links can be followed locally, and to `MAIL_OUTBOX_DIR` when a test asks for that.
 */
export function createMailer(config: AuthConfig, logger: Logger): Mailer {
  if (config.smtpUrl === null) return logMailer(logger, config.mailOutboxDir);
  // The defaults wait up to 10 minutes: notices about someone overdue go out one after another.
  const transport = nodemailer.createTransport({
    url: config.smtpUrl,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 30_000,
  });
  return {
    async send(message) {
      await transport.sendMail({ from: config.mailFrom, ...message });
    },
  };
}

/** Development stand-in: the message text (with its link) goes to the log, and to a file each in `outboxDir`. */
export function logMailer(logger: Logger, outboxDir: string | null = null): Mailer {
  let written = 0;
  return {
    async send(message) {
      logger.warn('email not sent (SMTP_URL unset); contents follow', {
        to: message.to,
        subject: message.subject,
        text: message.text,
      });
      if (outboxDir === null) return;
      await mkdir(outboxDir, { recursive: true });
      const file = join(outboxDir, `${String(Date.now())}-${String(++written)}.json`);
      // Renamed once it is whole: a test that watches the folder never reads half a message.
      await writeFile(`${file}.part`, JSON.stringify(message));
      await rename(`${file}.part`, file);
    },
  };
}

/** Test double that keeps every message. */
export function memoryMailer(): Mailer & { readonly sent: MailMessage[] } {
  const sent: MailMessage[] = [];
  return {
    sent,
    send(message) {
      sent.push(message);
      return Promise.resolve();
    },
  };
}
