import type { MailMessage } from '../../domain/mail.js';
import type { DayRange } from '../../domain/mark-days.js';

const APP_NAME = 'Georgia Hunts';

const UNEXPECTED = `If you didn't expect this email, you can ignore it.`;

interface Link {
  readonly label: string;
  readonly url: string;
}

/**
 * Plain text plus a minimal HTML body; every value is escaped, links are the only markup. `after` stands under the link, and
 * may end in a small link of its own.
 */
export function message(
  to: string,
  subject: string,
  lines: readonly string[],
  link: Link,
  after: string | { readonly text: string; readonly action: Link } = UNEXPECTED,
): MailMessage {
  const last = typeof after === 'string' ? { text: after, action: null } : after;
  const text = [
    ...lines,
    '',
    `${link.label}: ${link.url}`,
    '',
    last.text,
    ...(last.action ? [`${last.action.label}: ${last.action.url}`] : []),
  ].join('\n');
  const small = last.action ? ` <a href="${escapeHtml(last.action.url)}">${escapeHtml(last.action.label)}</a>` : '';
  const paragraphs = lines.map((l) => `<p>${escapeHtml(l)}</p>`).join('');
  const html =
    `<!doctype html><html><body style="font-family:system-ui,sans-serif;line-height:1.5;max-width:560px">` +
    paragraphs +
    `<p><a href="${escapeHtml(link.url)}" style="display:inline-block;padding:10px 16px;background:#2f6b3a;color:#fff;border-radius:6px;text-decoration:none">${escapeHtml(link.label)}</a></p>` +
    `<p style="color:#666;font-size:13px">Or paste this link into your browser:<br>${escapeHtml(link.url)}</p>` +
    `<p style="color:#666;font-size:13px">${escapeHtml(last.text)}${small}</p>` +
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

/** What a hunt invite email says about the hunt. */
export interface HuntInviteNotice {
  readonly sender: string;
  /** "Deer · Archery at Allatoona WMA". */
  readonly hunt: string;
  /** The ranges of days invited to; null for the whole hunt. */
  readonly days: readonly DayRange[] | null;
  readonly note: string;
}

/** A friend going on a hunt invited the recipient to it. */
export function huntInviteEmail(to: string, url: string, invite: HuntInviteNotice): MailMessage {
  const from = oneLine(invite.sender);
  const days = invite.days && invite.days.length > 0 ? inviteDaysPhrase(invite.days) : 'for the whole hunt';
  const note = invite.note.replace(/\s+/g, ' ').trim();
  return message(
    to,
    `${from} invited you to a hunt on ${APP_NAME}`,
    [
      `${from} is going on ${invite.hunt.replace(/\s+/g, ' ').trim()} and invited you ${days}.`,
      ...(note ? [`“${note}”`] : []),
      'Accept on the Friends page, and the hunt is marked Going for you. You can turn these emails off on your account page.',
    ],
    { label: 'See the invite', url },
  );
}

/** What a trip invite email says. Never the trip's places: an email can be forwarded. */
export interface TripInviteNotice {
  readonly sender: string;
  /** Null when the trip's name says where it is (`nameTellsPlace`). */
  readonly trip: string | null;
  readonly from: string;
  readonly to: string;
}

/** A friend invited the recipient onto a trip. */
export function tripInviteEmail(to: string, url: string, invite: TripInviteNotice): MailMessage {
  const from = oneLine(invite.sender);
  const trip = invite.trip === null ? 'a trip' : `“${oneLine(invite.trip)}”`;
  const dates =
    invite.from === invite.to
      ? `on ${dayLabel(invite.from)}`
      : `from ${dayLabel(invite.from)} to ${dayLabel(invite.to)}`;
  return message(
    to,
    `${from} invited you on a trip on ${APP_NAME}`,
    [
      `${from} invited you on ${trip}, ${dates}.`,
      'Open the trip to see who is going and the plan, and to join for the days you can make. You can turn these emails off on your account page.',
    ],
    { label: 'See the trip', url },
  );
}

/** Owner/staff alert for a reported trip message. Never includes trip name, location, coordinates, or message text. */
export function messageReportedEmail(
  to: string,
  url: string,
  report: { readonly reportId: number; readonly hasPhotos: boolean },
): MailMessage {
  return message(
    to,
    `A trip message was reported on ${APP_NAME}`,
    [
      `Someone reported a message${report.hasPhotos ? ' with a photo' : ''} on a trip (report #${String(report.reportId)}).`,
      'Review only that message in the admin area and decide whether to remove or dismiss it.',
    ],
    { label: 'Review reported message', url },
  );
}

/** To staff: a report of a nearby request. Who it is about and where stay in the admin area. */
export function nearbyAskReportedEmail(to: string, url: string, reportId: number): MailMessage {
  return message(
    to,
    `A nearby request was reported on ${APP_NAME}`,
    [
      `Someone who was asked whether they had seen an overdue hunter reported the request (report #${String(reportId)}).`,
      'The hunter it is about has been emailed a link to stop it. Review who sent it in the admin area.',
    ],
    { label: 'Review reported request', url },
  );
}

/** "Oct 3, 2026" for an ISO date (read as a calendar day, not a moment). */
function dayLabel(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

/** "Oct 3" for an ISO date. */
function shortDay(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

/**
 * "on Oct 3, 2026", "from Oct 3, 2026 to Oct 6, 2026" for one range; "on Sep 12–16, Sep 19–20 and Sep 26, 2026"
 * for several (the year of the last day).
 */
function inviteDaysPhrase(days: readonly DayRange[]): string {
  const [only] = days;
  if (days.length === 1 && only) {
    return only.from === only.to ? `on ${dayLabel(only.from)}` : `from ${dayLabel(only.from)} to ${dayLabel(only.to)}`;
  }
  const parts = days.map((d) => {
    if (d.from === d.to) return shortDay(d.from);
    const sameMonth = d.from.slice(0, 7) === d.to.slice(0, 7);
    return sameMonth
      ? `${shortDay(d.from)}–${d.to.slice(8).replace(/^0/, '')}`
      : `${shortDay(d.from)} – ${shortDay(d.to)}`;
  });
  const last = parts.pop() ?? '';
  const year = days.at(-1)?.to.slice(0, 4) ?? '';
  return `on ${parts.join(', ')} and ${last}, ${year}`;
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

export function ownerNearbyAskEmail(
  to: string,
  stopUrl: string,
  info: {
    readonly areaLabel: string;
    readonly recipientCount: number;
    readonly requesterLabel: string;
    readonly isAuto: boolean;
  },
): MailMessage {
  const who = oneLine(info.requesterLabel);
  const count = info.recipientCount;
  const reached =
    count === 0
      ? 'No opted-in hunters were in the area right now.'
      : `${String(count)} opted-in ${count === 1 ? 'hunter was' : 'hunters were'} asked.`;
  return message(
    to,
    `We asked nearby hunters about you (${oneLine(info.areaLabel)})`,
    [
      info.isAuto
        ? `Because you have been overdue for 24 hours, ${APP_NAME} asked other opted-in hunters near ${oneLine(info.areaLabel)} if they have seen you.`
        : `${who} asked other opted-in hunters near ${oneLine(info.areaLabel)} if they have seen you.`,
      reached,
      'They were only given your first name, general area, how long you are overdue, and a short vehicle description (never your last name, phone number, full tag, trip name, or exact coordinates).',
      'If you are safe or want to stop this request right away, use the link below.',
    ],
    { label: 'Stop this request', url: stopUrl },
    'If you are safe, please also check in on your trip so your group knows.',
  );
}

export function ownerNearbyReportEmail(
  to: string,
  stopUrl: string,
  info: {
    readonly areaLabel: string;
    readonly reason: string;
  },
): MailMessage {
  return message(
    to,
    `Someone reported a nearby request about you`,
    [
      `A hunter who received the nearby request about you near ${oneLine(info.areaLabel)} reported it.`,
      `Reason given: ${oneLine(info.reason)}`,
      'If you did not mean for this request to be sent or you are safe, you can stop it immediately using the link below.',
    ],
    { label: 'Stop this request', url: stopUrl },
    'You can also turn off "Let others ask nearby groups if I’m overdue" in your account settings.',
  );
}

/** A user-chosen name, safe for a subject line: one line, at most 80 characters. */
export function oneLine(name: string): string {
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
