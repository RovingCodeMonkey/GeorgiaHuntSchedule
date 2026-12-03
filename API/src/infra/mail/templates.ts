import type { MailMessage } from '../../domain/mail.js';

const APP_NAME = 'Georgia Hunts';

/** Plain text plus a minimal HTML body; every value is escaped, links are the only markup. */
function message(
  to: string,
  subject: string,
  lines: readonly string[],
  link: { label: string; url: string },
): MailMessage {
  const text = [
    ...lines,
    '',
    `${link.label}: ${link.url}`,
    '',
    `If you didn't expect this email, you can ignore it.`,
  ].join('\n');
  const paragraphs = lines.map((l) => `<p>${escapeHtml(l)}</p>`).join('');
  const html =
    `<!doctype html><html><body style="font-family:system-ui,sans-serif;line-height:1.5;max-width:560px">` +
    paragraphs +
    `<p><a href="${escapeHtml(link.url)}" style="display:inline-block;padding:10px 16px;background:#2f6b3a;color:#fff;border-radius:6px;text-decoration:none">${escapeHtml(link.label)}</a></p>` +
    `<p style="color:#666;font-size:13px">Or paste this link into your browser:<br>${escapeHtml(link.url)}</p>` +
    `<p style="color:#666;font-size:13px">If you didn't expect this email, you can ignore it.</p>` +
    `</body></html>`;
  return { to, subject, text, html };
}

export function inviteEmail(to: string, url: string, expiresHours: number, invitedBy: string | null): MailMessage {
  return message(
    to,
    `You're invited to ${APP_NAME}`,
    [
      invitedBy
        ? `${invitedBy} invited you to the ${APP_NAME} admin site.`
        : `You're invited to the ${APP_NAME} admin site.`,
      `Open the link to choose a password, or continue with Google or Microsoft using this email address. The link works once and expires in ${String(expiresHours)} hours.`,
    ],
    { label: 'Accept the invitation', url },
  );
}

export function resetPasswordEmail(to: string, url: string): MailMessage {
  return message(
    to,
    `Reset your ${APP_NAME} password`,
    ['Someone asked to reset the password for this account. The link works once and expires in 1 hour.'],
    { label: 'Choose a new password', url },
  );
}

export function verifyEmail(to: string, url: string): MailMessage {
  return message(
    to,
    `Confirm your email for ${APP_NAME}`,
    ['Confirm this email address to finish setting up your account.'],
    {
      label: 'Confirm email',
      url,
    },
  );
}

export function changeEmailConfirmation(to: string, newEmail: string, url: string): MailMessage {
  return message(
    to,
    `Confirm your new ${APP_NAME} email`,
    [`Someone asked to change this account's email address to ${newEmail}. Approve the change only if it was you.`],
    { label: 'Approve the change', url },
  );
}

export function deleteAccountEmail(to: string, url: string): MailMessage {
  return message(
    to,
    `Confirm deleting your ${APP_NAME} account`,
    ['Someone asked to delete this account. This cannot be undone.'],
    { label: 'Delete my account', url },
  );
}

export function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}
