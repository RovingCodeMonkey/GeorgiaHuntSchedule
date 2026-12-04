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

/** A user (not staff) invited a friend to the site. */
export function friendInviteEmail(to: string, url: string, expiresHours: number, inviter: string): MailMessage {
  const invitedBy = oneLine(inviter);
  return message(
    to,
    `${invitedBy} invited you to ${APP_NAME}`,
    [
      `${invitedBy} invited you to ${APP_NAME}, to plan Georgia hunts together. Once you join, you'll be friends on the site and can see which hunts each of you is interested in or going on.`,
      `Open the link to choose a password, or continue with Google or Microsoft using this email address. The link works once and expires in ${String(expiresHours)} hours.`,
    ],
    { label: 'Accept the invitation', url },
  );
}

export function friendRequestEmail(to: string, url: string, sender: string): MailMessage {
  const from = oneLine(sender);
  return message(
    to,
    `${from} wants to be friends on ${APP_NAME}`,
    [
      `${from} sent you a friend request on ${APP_NAME}. Friends see which hunts each other is interested in or going on, and can invite each other to hunts.`,
      'You can turn these emails off on your account page.',
    ],
    { label: 'See the request', url },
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

/** A user-chosen name, safe for a subject line: one line, at most 80 characters. */
function oneLine(name: string): string {
  return name.replace(/\s+/g, ' ').trim().slice(0, 80) || 'Someone';
}

export function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}
