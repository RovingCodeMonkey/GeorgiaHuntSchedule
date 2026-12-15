import { z } from 'zod';
import { LocationTypeSchema } from './hunt.js';

/**
 * The booklet's own entry for a hunt: the area's whole listing, or the statewide table it came from, kept as
 * typed lines (never markup) so the Web decides the look. One excerpt per listing or table; hunts point at the
 * lines they came from by their identity, never their id (ids differ between databases).
 */

/** What a listing line is, from the parser's own classification. */
export const EXCERPT_LINE_KINDS = [
  /** The area's name as printed. */
  'title',
  /** The header's icon glyphs. */
  'icons',
  /** Acres, phone, or an area tag line ("Archery Only Area"). */
  'info',
  /** A species box heading ("DEER & BEAR") or a sub-area heading. */
  'box',
  /** A weapon or weekday label ("FIREARMS") or a sub-area label inside a box. */
  'label',
  /** A season line ("» Oct. 18-31"). */
  'hunt',
  /** AREA NOTES, DIRECTIONS, or a box the parser skips (dog training). */
  'heading',
  /** Prose, joined into paragraphs. */
  'body',
  /** A bulleted line that isn't a season (inside AREA NOTES or a skipped box). */
  'item',
] as const;
export type ExcerptLineKind = (typeof EXCERPT_LINE_KINDS)[number];

/** A line's rectangle on its page in PDF points: x, y (baseline, from the bottom), width, height. */
export const ExcerptBoxSchema = z.tuple([z.number(), z.number(), z.number(), z.number()]);
export type ExcerptBox = z.infer<typeof ExcerptBoxSchema>;

/** An icon glyph and its name in the booklet's own legend ("Q" → "Quota Hunt"). */
export const ExcerptIconSchema = z.object({ glyph: z.string().min(1).max(8), name: z.string().min(1).max(60) });
export type ExcerptIcon = z.infer<typeof ExcerptIconSchema>;

export const ExcerptLineSchema = z.object({
  kind: z.enum(EXCERPT_LINE_KINDS),
  /** The printed words, icon glyphs and bullets left out. */
  text: z.string().max(4000),
  /** The line's icons, in order (absent when none). */
  icons: z.array(ExcerptIconSchema).max(12).optional(),
  page: z.number().int().min(1),
  box: ExcerptBoxSchema.nullable(),
  /** Copied from the area a "same season dates and regulations as …" listing points to. */
  copied: z.literal(true).optional(),
});
export type ExcerptLine = z.infer<typeof ExcerptLineSchema>;

export const ListingExcerptSchema = z.object({
  kind: z.literal('listing'),
  name: z.string().min(1),
  location_type: LocationTypeSchema,
  lines: z.array(ExcerptLineSchema).min(1).max(2000),
});
export type ListingExcerpt = z.infer<typeof ListingExcerptSchema>;

export const TableExcerptRowSchema = z.object({
  /** One cell per heading, as printed (merged cells repeated on every row they cover). */
  cells: z.array(z.string().max(4000)),
  page: z.number().int().min(1),
  box: ExcerptBoxSchema.nullable(),
});
export type TableExcerptRow = z.infer<typeof TableExcerptRowSchema>;

export const TableExcerptSchema = z.object({
  kind: z.literal('table'),
  /** Text above the header row ("YELLOW", "EXTENDED ARCHERY SEASON"), when there is one. */
  title: z.string().nullable(),
  headings: z.array(z.string()).min(1).max(12),
  rows: z.array(TableExcerptRowSchema).max(400),
  notes: z.string().max(8000),
});
export type TableExcerpt = z.infer<typeof TableExcerptSchema>;

export const BookletExcerptSchema = z.discriminatedUnion('kind', [ListingExcerptSchema, TableExcerptSchema]);
export type BookletExcerpt = z.infer<typeof BookletExcerptSchema>;

/** Which excerpt a parser draft came from, and its lines there (table excerpts: row indexes). */
export interface ExcerptRef {
  readonly key: string;
  readonly lines: readonly number[];
}

/** The fields that tell a booklet hunt apart; the re-import matcher's identity. */
export const HuntIdentitySchema = z.object({
  location_type: LocationTypeSchema,
  location_name: z.string().min(1),
  animal: z.string().min(1),
  weapon_type: z.string().min(1),
  start_date: z.iso.date().nullable(),
  end_date: z.iso.date().nullable(),
});
export type HuntIdentity = z.infer<typeof HuntIdentitySchema>;

export const ExcerptKeySchema = z.string().min(1).max(200);

export const StoredExcerptSchema = z.object({
  /** The listing's area key, or `table:<page>:<n>`. */
  key: ExcerptKeySchema,
  page_from: z.number().int().min(1),
  page_to: z.number().int().min(1),
  body: BookletExcerptSchema,
});
export type StoredExcerpt = z.infer<typeof StoredExcerptSchema>;

export const BookletLinkSchema = HuntIdentitySchema.extend({
  excerpt: ExcerptKeySchema,
  lines: z.array(z.number().int().min(0)).min(1).max(200),
});
export type BookletLink = z.infer<typeof BookletLinkSchema>;

export const BOOKLET_SEED_FORMAT = 1;

/** `seed/booklet-YYYY.json`: one year's excerpts and the hunts' links to them. */
export const BookletSeedSchema = z
  .object({
    format: z.literal(BOOKLET_SEED_FORMAT),
    seasonStartYear: z.number().int().min(2000).max(2100),
    /** The booklet the excerpts were read from; it must be the one the year's hunts came from. */
    source: z.object({ file: z.string().min(1), sha256: z.string().regex(/^[0-9a-f]{64}$/) }),
    excerpts: z.array(StoredExcerptSchema),
    links: z.array(BookletLinkSchema),
  })
  .superRefine((seed, ctx) => {
    const keys = new Set<string>();
    for (const excerpt of seed.excerpts) {
      if (keys.has(excerpt.key)) ctx.addIssue({ code: 'custom', message: `excerpt ${excerpt.key} twice` });
      keys.add(excerpt.key);
    }
    for (const link of seed.links) {
      if (!keys.has(link.excerpt)) {
        ctx.addIssue({ code: 'custom', message: `link to unknown excerpt ${link.excerpt}` });
      }
    }
  });
export type BookletSeed = z.infer<typeof BookletSeedSchema>;

/** One year's excerpts as an extraction read them. */
export interface BookletExtraction {
  readonly excerpts: readonly StoredExcerpt[];
  readonly links: readonly BookletLink[];
}

/** The identity's key, for matching hunts to links. */
export function identityKey(identity: HuntIdentity): string {
  return JSON.stringify([
    identity.location_type,
    identity.location_name,
    identity.animal,
    identity.weapon_type,
    identity.start_date,
    identity.end_date,
  ]);
}

// ----- responses (also the Web's types, through `http/rpc.ts`) -----

export interface BookletExcerptDto {
  readonly key: string;
  readonly page_from: number;
  readonly page_to: number;
  readonly body: BookletExcerpt;
}

/** `GET /api/hunts/:id/booklet`: the hunt's listing or table and its own lines there. */
export interface HuntBookletDto {
  /** Hunt year (the booklet's first year). */
  readonly season: number;
  /** The booklet's file name. */
  readonly file: string;
  readonly excerpt: BookletExcerptDto;
  /** The hunt's own lines (listing line indexes; table row indexes). */
  readonly lines: readonly number[];
  /** Staff corrected this hunt; the excerpt shows what the booklet printed. */
  readonly staff_edited: boolean;
}

/** `GET /api/public-lands/:id/booklet?season=`: every listing the land's hunts of that year come from. */
export interface LandBookletDto {
  readonly season: number;
  /** Null when the year has no excerpts. */
  readonly file: string | null;
  readonly excerpts: readonly BookletExcerptDto[];
}

/** `GET /api/public-lands/:id/booklet?season=`. */
export const LandBookletQuerySchema = z.object({ season: z.coerce.number().int().min(2000).max(2100) });

/** Pages an excerpt covers, first to last. */
export function excerptPages(body: BookletExcerpt): { from: number; to: number } {
  const pages = body.kind === 'listing' ? body.lines.map((l) => l.page) : body.rows.map((r) => r.page);
  return { from: Math.min(...pages), to: Math.max(...pages) };
}
