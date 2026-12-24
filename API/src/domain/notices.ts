/**
 * County-wide rule notices: today Georgia DNR's Chronic Wasting Disease Management Area (CMA), the
 * counties where carcass transport and testing rules apply to deer. A notice is a rule, not an
 * estimate: it names its source and is shown on every hunt of its animal that touches a county.
 */
import { z } from 'zod';

export const NOTICE_KINDS = ['cwd'] as const;
export type NoticeKind = (typeof NOTICE_KINDS)[number];

/** The animal each kind applies to (lower case, as hunts are compared). */
export const NOTICE_ANIMALS: Readonly<Record<NoticeKind, string>> = { cwd: 'deer' };

/** Each kind's full name, for downloads (cards have room only for "CWD area"). */
export const NOTICE_TITLES: Readonly<Record<NoticeKind, string>> = {
  cwd: 'Chronic Wasting Disease (CWD) Management Area',
};

export const NOTICES_FORMAT = 'ga-hunts/county-notices/v1';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'expected YYYY-MM-DD');

export const NoticeCountySchema = z.object({
  /** County name without "County", as in the Census outlines. */
  county: z.string().trim().min(1),
  /** The day DNR announced the county's inclusion, when known. */
  since: isoDate.nullable(),
});
export type NoticeCounty = z.infer<typeof NoticeCountySchema>;

export const CountyNoticeSetSchema = z.object({
  kind: z.enum(NOTICE_KINDS),
  name: z.string().trim().min(1),
  source_url: z.url(),
  /** The DNR page's date for the list as committed. */
  as_of: isoDate,
  counties: z.array(NoticeCountySchema).min(1),
});
export type CountyNoticeSet = z.infer<typeof CountyNoticeSetSchema>;

/** `seed/county-notices.json`. */
export const CountyNoticeSeedSchema = z
  .object({
    format: z.literal(NOTICES_FORMAT),
    notices: z.array(CountyNoticeSetSchema),
  })
  .superRefine((seed, ctx) => {
    const kinds = new Set<string>();
    for (const set of seed.notices) {
      if (kinds.has(set.kind)) ctx.addIssue({ code: 'custom', message: `notice kind "${set.kind}" is listed twice` });
      kinds.add(set.kind);
      const names = new Set<string>();
      for (const c of set.counties) {
        const key = c.county.toLowerCase();
        if (names.has(key))
          ctx.addIssue({ code: 'custom', message: `${set.kind}: county "${c.county}" is listed twice` });
        names.add(key);
      }
    }
  });
export type CountyNoticeSeed = z.infer<typeof CountyNoticeSeedSchema>;

/** One stored county of a notice. */
export interface CountyNotice {
  readonly kind: NoticeKind;
  readonly county: string;
  readonly since: string | null;
  readonly sourceUrl: string;
}

/** A notice on a hunt or a public land: its kind and the counties it covers there, sorted. */
export interface PlaceNotice {
  readonly kind: NoticeKind;
  readonly counties: readonly string[];
}

/**
 * The notices for a place in the given counties, one per kind, kinds in `NOTICE_KINDS` order.
 * `animal` limits them to the kinds that apply to it (absent: every kind).
 */
export function noticesFor(
  placeCounties: readonly string[],
  notices: readonly CountyNotice[],
  animal?: string,
): PlaceNotice[] {
  const here = new Set(placeCounties.map((c) => c.toLowerCase()));
  const out: PlaceNotice[] = [];
  for (const [kind, rows] of noticesByKind(notices)) {
    if (animal !== undefined && NOTICE_ANIMALS[kind] !== animal.toLowerCase()) continue;
    const counties = rows
      .filter((n) => here.has(n.county.toLowerCase()))
      .map((n) => n.county)
      .sort((a, b) => a.localeCompare(b));
    if (counties.length > 0) out.push({ kind, counties: [...new Set(counties)] });
  }
  return out;
}

/** Stored notices grouped by kind, kinds in `NOTICE_KINDS` order (kinds without counties left out). */
export function noticesByKind(notices: readonly CountyNotice[]): Map<NoticeKind, CountyNotice[]> {
  const out = new Map<NoticeKind, CountyNotice[]>();
  for (const kind of NOTICE_KINDS) out.set(kind, []);
  for (const n of notices) out.get(n.kind)?.push(n);
  for (const [kind, rows] of out) if (rows.length === 0) out.delete(kind);
  return out;
}
