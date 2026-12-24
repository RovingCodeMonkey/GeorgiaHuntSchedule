import nodemailer from 'nodemailer';
import type { AuthConfig } from '../../config/env.js';
import type { MailMessage, Mailer } from '../../domain/mail.js';
import type { Logger } from '../../lib/logger.js';

/**
 * SMTP when `SMTP_URL` is set; otherwise (development only, enforced by `loadConfig`) each
 * email is written to the log so links can be followed locally.
 */
export function createMailer(config: AuthConfig, logger: Logger): Mailer {
  if (config.smtpUrl === null) return logMailer(logger);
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

/** Development stand-in: the message text (with its link) goes to the log. */
export function logMailer(logger: Logger): Mailer {
  return {
    send(message) {
      logger.warn('email not sent (SMTP_URL unset); contents follow', {
        to: message.to,
        subject: message.subject,
        text: message.text,
      });
      return Promise.resolve();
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
