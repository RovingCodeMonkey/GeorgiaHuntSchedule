import { describe, expect, it } from 'vitest';
import type { ListingExcerpt, TableExcerpt } from '../../src/api/client';
import {
  blocksOf,
  bookletName,
  excerptPageLabel,
  iconNames,
  listingView,
  pagesLabel,
  tableView,
} from '../../src/booklet/excerpt';
import { LISTING, TABLE } from '../msw/booklet';

const listing = LISTING.body as ListingExcerpt;
const table = TABLE.body as TableExcerpt;

describe('page labels', () => {
  it('names the booklet by its hunt year', () => {
    expect(bookletName(2025)).toBe('2025–2026 booklet');
  });

  it('says page, a range of pages, or each page', () => {
    expect(pagesLabel([])).toBeNull();
    expect(pagesLabel([30, 30])).toBe('page 30');
    expect(pagesLabel([31, 30])).toBe('pages 30–31');
    expect(pagesLabel([30, 47])).toBe('pages 30, 47');
  });

  it("labels an excerpt by its own lines' pages", () => {
    expect(excerptPageLabel(2025, listing)).toBe('2025–2026 booklet, pages 30–31');
    expect(excerptPageLabel(2025, table)).toBe('2025–2026 booklet, page 15');
    const copied: ListingExcerpt = {
      ...listing,
      lines: [
        { kind: 'title', text: 'COCHRANS CREEK VPA', page: 63, box: null },
        { kind: 'hunt', text: 'Oct. 13-15', page: 47, box: null, copied: true },
      ],
    };
    expect(excerptPageLabel(2023, copied)).toBe('2023–2024 booklet, page 63');
  });
});

describe('listingView', () => {
  it("marks the hunt's own line and groups season lines into one list", () => {
    const view = listingView(listing, [7], false);
    const lists = view.own.filter((b) => b.type === 'list');
    expect(lists.map((l) => l.items.map((i) => i.line.text))).toEqual([
      ['Sept. 13-Oct. 17'],
      ['Oct. 18-31', 'Nov. 1-Jan. 1'],
    ]);
    const current = view.own.flatMap((b) => (b.type === 'list' ? b.items : [b.item])).filter((i) => i.current);
    expect(current.map((i) => i.index)).toEqual([7]);
    // Not folded: the directions stay in place.
    expect(view.directions).toEqual([]);
    expect(view.own.some((b) => b.type === 'line' && b.item.line.text === 'DIRECTIONS')).toBe(true);
  });

  it('folds the directions apart, without their heading, up to the next heading or box', () => {
    const lines: ListingExcerpt['lines'] = [
      ...listing.lines,
      { kind: 'box', text: 'TURKEY', page: 31, box: null },
      { kind: 'hunt', text: 'Apr. 4-May 15', page: 31, box: null },
    ];
    const view = listingView({ ...listing, lines }, [], true);
    expect(view.directions.map((b) => (b.type === 'line' ? b.item.line.text : ''))).toEqual([
      'From Cartersville take HWY 20 east from I-75, 5.5 miles to check station.',
    ]);
    const own = view.own.map((b) => (b.type === 'line' ? b.item.line.text : b.items.map((i) => i.line.text).join('|')));
    expect(own).not.toContain('DIRECTIONS');
    expect(own.slice(-2)).toEqual(['TURKEY', 'Apr. 4-May 15']);
  });

  it('keeps copied lines apart, with their pages', () => {
    const lines: ListingExcerpt['lines'] = [
      { kind: 'title', text: 'COCHRANS CREEK VPA', page: 63, box: null },
      { kind: 'body', text: 'Same season dates as Dawson Forest WMA; see page 47.', page: 63, box: null },
      { kind: 'box', text: 'DEER & BEAR', page: 47, box: null, copied: true },
      { kind: 'hunt', text: 'Oct. 13-15', page: 48, box: null, copied: true },
    ];
    const view = listingView({ ...listing, lines }, [3], true);
    expect(view.own).toHaveLength(2);
    expect(view.copiedPages).toEqual([47, 48]);
    expect(view.copied[1]).toMatchObject({ type: 'list', items: [{ index: 3, current: true }] });
  });
});

describe('blocksOf', () => {
  it('starts a new list when the kind changes', () => {
    const shown = (kind: 'hunt' | 'item' | 'body', index: number) => ({
      line: { kind, text: String(index), page: 1, box: null },
      index,
      current: false,
    });
    const blocks = blocksOf([shown('hunt', 0), shown('item', 1), shown('item', 2), shown('body', 3), shown('hunt', 4)]);
    expect(blocks.map((b) => (b.type === 'list' ? `${b.kind}:${String(b.items.length)}` : 'line'))).toEqual([
      'hunt:1',
      'item:2',
      'line',
      'hunt:1',
    ]);
  });
});

describe('tableView', () => {
  it("keeps the hunt's rows, or every row without one", () => {
    expect(tableView(table, [1]).rows.map((r) => r.index)).toEqual([1]);
    expect(tableView(table, []).rows).toHaveLength(2);
    expect(tableView(table, []).notes).toBe('Firearms: see the zone map.');
  });
});

it('names icons once each, from the legend', () => {
  const icons = {
    kind: 'hunt' as const,
    text: 'Nov. 1',
    page: 1,
    box: null,
    icons: [...(listing.lines[1]?.icons ?? [])],
  };
  icons.icons.push({ glyph: 'C', name: 'Youth Hunt' });
  expect(iconNames(icons)).toEqual(['Youth Hunt', 'Specialty Hunt']);
});
