/**
 * The booklet excerpt: every listing kept line by line, in reading order, with the lines each draft came
 * from (the parsers' own classification), and each statewide table as printed.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import type { ExcerptLine, TableExcerpt } from '../../src/domain/booklet.js';
import type { DraftHunt } from '../../src/domain/hunt.js';
import { detectLegend } from '../../src/parser/legend.js';
import { parseListings, type ListingParseResult, type ParsedListing } from '../../src/parser/listings.js';
import { parseStatewide } from '../../src/parser/statewide.js';
import { loadPages, range, type FixtureSet } from '../helpers/fixtures.js';

function listings(set: FixtureSet, pages: number[]): ListingParseResult {
  const loaded = loadPages(pages, set);
  return parseListings(loaded, { legend: detectLegend(loaded, georgiaProfile), profile: georgiaProfile });
}

const listingOf = (result: ListingParseResult, key: string): ParsedListing => {
  const found = result.listings.find((l) => l.key === key);
  if (!found) throw new Error(`no listing ${key}`);
  return found;
};
const linesOf = (listing: ParsedListing, hunt: DraftHunt | undefined): ExcerptLine[] =>
  (hunt?.excerpt?.lines ?? []).map((k) => listing.lines[k]).filter((l): l is ExcerptLine => l !== undefined);

describe('2025–2026 listings', () => {
  let result: ListingParseResult;
  beforeAll(() => {
    result = listings('2025', range(30, 51));
  });

  it('keeps Allatoona WMA as printed, in order, with icons named from the legend', () => {
    const allatoona = listingOf(result, 'ALLATOONA WMA');
    expect(allatoona.lines.map((l) => `${l.kind}: ${l.text}`)).toEqual([
      'title: ALLATOONA WMA',
      'icons: ',
      'info: 6,818 acres • 706.295.6041',
      'box: DEER & BEAR',
      'label: ARCHERY',
      'hunt: Sept. 13-Oct. 17',
      'label: FIREARMS',
      'hunt: Oct. 18-31',
      'hunt: Nov. 1-Jan. 1',
      'box: TURKEY',
      'hunt: Apr. 4-May 15',
      'box: COYOTE',
      'hunt: May 16-31',
      'heading: AREA NOTES',
      expect.stringMatching(/^body: Firearms prohibited in U\.S\. Corps .* No ATVs\. No camping\.$/),
      'heading: DIRECTIONS',
      'body: From Cartersville Take HWY 20 east from I-75, 5.5 miles to check station.',
    ]);
    expect(allatoona.lines[1]?.icons).toEqual([
      { glyph: 'C', name: 'Youth Hunt' },
      { glyph: 'HC', name: 'Specialty Hunt' },
    ]);
    // Every line has its page and its rectangle on it.
    expect(allatoona.lines.every((l) => l.page === 30 && l.box !== null)).toBe(true);
  });

  it("points each hunt at its own line; one bullet's Deer and Bear rows share it", () => {
    const allatoona = listingOf(result, 'ALLATOONA WMA');
    const firearms = result.hunts.find((h) => h.area_key === 'ALLATOONA WMA' && h.source_text.endsWith('Oct. 18-31'));
    expect(firearms?.animals).toEqual(['Deer', 'Bear']);
    expect(linesOf(allatoona, firearms)).toEqual([
      expect.objectContaining({ kind: 'hunt', text: 'Oct. 18-31', icons: [{ glyph: 'HC', name: 'Specialty Hunt' }] }),
    ]);
  });

  it('names a quota icon with its number of hunters', () => {
    const ocmulgee = listingOf(result, 'OCMULGEE WMA');
    expect(ocmulgee.lines.find((l) => l.text === 'Apr. 4-10')?.icons).toEqual([
      { glyph: 'Q60', name: 'Quota Hunt (60)' },
    ]);
  });

  it('points a season read from prose at that prose (Ocmulgee PFA alligators, the lake waterfowl)', () => {
    const ocmulgee = listingOf(result, 'OCMULGEE WMA');
    const of = (animal: string): ExcerptLine[] =>
      linesOf(
        ocmulgee,
        result.hunts.find((h) => h.area_key === 'OCMULGEE WMA' && h.animals.includes(animal)),
      );
    expect(of('Alligator').map((l) => l.text)).toEqual([expect.stringMatching(/^Alligator hunting on Ocmulgee PFA/)]);
    expect(of('Waterfowl').map((l) => l.text)).toEqual([expect.stringMatching(/Waterfowl hunting on PFA lake/)]);
  });

  it('gives every draft an excerpt with lines that exist', () => {
    expect(result.hunts.filter((h) => !h.excerpt)).toEqual([]);
    for (const hunt of result.hunts) {
      const listing = listingOf(result, hunt.excerpt?.key ?? '');
      expect(linesOf(listing, hunt)).toHaveLength(hunt.excerpt?.lines.length ?? -1);
    }
  });

  it('keeps listing keys unique', () => {
    const keys = result.listings.map((l) => l.key);
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe('2023–2024 listings', () => {
  let result: ListingParseResult;
  beforeAll(() => {
    result = listings('2023', range(44, 72));
  });

  it('keeps a skipped box (bird dog training) as a heading and its text', () => {
    const ceylon = listingOf(result, 'CEYLON WMA');
    const at = ceylon.lines.findIndex((l) => l.kind === 'heading' && l.text === 'BIRD DOG TRAINING');
    expect(at).toBeGreaterThan(0);
    expect(ceylon.lines[at + 1]?.kind).toBe('body');
    expect(ceylon.lines[at + 1]?.text).toMatch(/^Intersection of Boat House/);
  });

  it('follows a listing onto the next page (Chestatee WMA)', () => {
    const chestatee = listingOf(result, 'CHESTATEE WMA');
    expect(new Set(chestatee.lines.map((l) => l.page))).toEqual(new Set([47, 48]));
    expect(chestatee.lines.at(-2)).toMatchObject({ kind: 'heading', text: 'DIRECTIONS', page: 48 });
  });

  it('gives a "same seasons as" area its own lines plus the other listing\'s, marked as copied', () => {
    const cochrans = listingOf(result, 'COCHRANS CREEK VPA');
    const own = cochrans.lines.filter((l) => !l.copied);
    expect(own.map((l) => l.kind)).toEqual(['title', 'info', 'body', 'heading', 'body']);
    expect(own[2]?.text).toMatch(/same season dates and regulations as Dawson Forest WMA/);
    const copied = cochrans.lines.filter((l) => l.copied);
    expect(copied[0]).toMatchObject({ kind: 'box', text: 'DEER & BEAR' });
    // Dawson Forest's directions are not Cochrans Creek's.
    expect(copied.some((l) => l.text === 'DIRECTIONS')).toBe(false);

    const hunts = result.hunts.filter((h) => h.area_key === 'COCHRANS CREEK VPA');
    expect(hunts.length).toBeGreaterThan(0);
    for (const hunt of hunts) {
      expect(hunt.excerpt?.key).toBe('COCHRANS CREEK VPA');
      expect(linesOf(cochrans, hunt).every((l) => l.copied === true && l.kind === 'hunt')).toBe(true);
    }
  });
});

describe('statewide tables', () => {
  it("keeps each table's title, headings, rows and notes, and points each row's drafts at it", () => {
    const result = parseStatewide(loadPages([15, 16, 18, 19]), georgiaProfile);
    expect(result.excerpts).toHaveLength(result.tables);
    expect(result.hunts.filter((h) => !h.excerpt)).toEqual([]);

    const green = result.hunts.find((h) => h.location_name === 'Zone Green' && h.weapon_type === 'Firearms');
    const excerpt = result.excerpts.find((e) => e.key === green?.excerpt?.key);
    const body = excerpt?.body as TableExcerpt;
    expect(body.kind).toBe('table');
    expect(body.title).toMatch(/GREEN/);
    expect(body.headings).toEqual(['EQUIPMENT', 'STARTING', 'ENDING', 'OPPORTUNITY']);
    expect(body.notes).toMatch(/^In Hancock, Harris/);
    const row = body.rows[green?.excerpt?.lines[0] ?? -1];
    expect(row?.cells[0]).toMatch(/Firearms/i);
    expect(row?.box).toHaveLength(4);
    expect(excerpt?.key).toMatch(/^table:\d+:\d+$/);
  });
});
