/** When quota hunts are applied for. DNR's dates are the same every year, so the profile keeps them as month and day. */

/** One kind of quota hunt's application dates. */
export interface QuotaDeadline {
  readonly animal: string;
  /** Only hunts with this tag ("Dog Hunting"); the first deadline that fits a hunt is its own. */
  readonly tag?: string;
  /** The first and last day to apply ("MM-DD"). */
  readonly opens: string;
  readonly closes: string;
}

export interface QuotaDeadlines {
  /** DNR's page with the dates. */
  readonly url: string;
  readonly deadlines: readonly QuotaDeadline[];
}

export type ApplicationStatus = 'not_open' | 'open' | 'closed' | 'unknown';

export interface QuotaApplication {
  readonly animal: string;
  readonly tag: string | null;
  /** ISO days; null when DNR's page gives none for this kind of hunt. */
  readonly opens: string | null;
  readonly closes: string | null;
  readonly status: ApplicationStatus;
  /** "Applications closed September 1". */
  readonly text: string;
}

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

const dayText = (iso: string): string =>
  `${MONTHS[Number(iso.slice(5, 7)) - 1] ?? ''} ${String(Number(iso.slice(8, 10)))}`;

/**
 * The application for a hunt of this animal and these tags in a hunt year, as it stands on `today`. Applications open
 * in the calendar year the season starts; a last day earlier in the year than the first (turkey's February 15) is in
 * the next one.
 */
export function quotaApplication(
  deadlines: readonly QuotaDeadline[],
  hunt: { readonly animal: string; readonly tags: readonly string[] },
  seasonStartYear: number,
  today: string,
): QuotaApplication {
  const found = deadlines.find((d) => d.animal === hunt.animal && (d.tag === undefined || hunt.tags.includes(d.tag)));
  if (!found) {
    const text = 'Application dates not listed: check with Georgia DNR';
    return { animal: hunt.animal, tag: null, opens: null, closes: null, status: 'unknown', text };
  }
  const opens = `${String(seasonStartYear)}-${found.opens}`;
  const closes = `${String(found.closes < found.opens ? seasonStartYear + 1 : seasonStartYear)}-${found.closes}`;
  const dates = { animal: found.animal, tag: found.tag ?? null, opens, closes };
  if (today < opens) {
    return { ...dates, status: 'not_open', text: `Applications open ${dayText(opens)}, until ${dayText(closes)}` };
  }
  if (today > closes) return { ...dates, status: 'closed', text: `Applications closed ${dayText(closes)}` };
  return { ...dates, status: 'open', text: `Apply by ${dayText(closes)}` };
}
