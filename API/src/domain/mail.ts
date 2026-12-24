/** Outgoing email port (sign-in links, invites). Adapters live in `infra/mail`. */

export interface MailMessage {
  readonly to: string;
  readonly subject: string;
  readonly text: string;
  readonly html: string;
  /** Extra headers, such as `Auto-Submitted` on a notice nobody typed. */
  readonly headers?: Readonly<Record<string, string>>;
}

export interface Mailer {
  send(message: MailMessage): Promise<void>;
}
