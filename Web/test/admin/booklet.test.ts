import type { AdminHuntDetailDto } from '@ga-hunts/api/rpc';
import { describe, expect, it } from 'vitest';
import { boxOnPicture, firstHuntPage, huntBoxes } from '../../src/admin/booklet';

type Box = [number, number, number, number];

const booklet = (lines: { page: number; box: Box | null; copied?: true }[], current: number[]) =>
  ({
    season: 2026,
    file: 'regs.pdf',
    excerpt: {
      key: 'a',
      page_from: 30,
      page_to: 31,
      body: {
        kind: 'listing',
        name: 'A WMA',
        location_type: 'WMA',
        lines: lines.map((l) => ({ kind: 'hunt', text: 'x', ...l })),
      },
    },
    lines: current,
    staff_edited: false,
  }) satisfies NonNullable<AdminHuntDetailDto['booklet']>;

describe('booklet page picture boxes', () => {
  it('turns a PDF-point line box into percentages of the picture, padded at the sides and flipped to the top', () => {
    // A 576 × 756 pt page drawn at 2×; a 100 × 8 pt line at x 100 on baseline 600.
    const at = boxOnPicture([100, 600, 100, 8], { width: 1152, height: 1512 }, 2);
    expect(at.left).toBeCloseTo((98 / 576) * 100);
    expect(at.width).toBeCloseTo((104 / 576) * 100);
    // Top: baseline + 8 − 1 pt = 607 pt from the bottom, 149 pt from the top; 2 pt hang below the baseline.
    expect(at.top).toBeCloseTo((149 / 756) * 100);
    expect(at.height).toBeCloseTo((9 / 756) * 100);
  });

  it('keeps a box on the picture', () => {
    const at = boxOnPicture([-10, 760, 700, 20], { width: 1152, height: 1512 }, 2);
    expect(at.left).toBe(0);
    expect(at.top).toBe(0);
    expect(at.width).toBe(100);
  });

  it("groups the hunt's own boxed lines by page, leaving out copied lines and lines without a box", () => {
    const b = booklet(
      [
        { page: 30, box: [1, 2, 3, 4] },
        { page: 31, box: [5, 6, 7, 8] },
        { page: 31, box: null },
        { page: 12, box: [9, 9, 9, 9], copied: true },
      ],
      [1, 2, 3],
    );
    expect([...huntBoxes(b)]).toEqual([[31, [[5, 6, 7, 8]]]]);
    expect(firstHuntPage(b, [30, 31])).toBe(31);
    expect(firstHuntPage(b, [30])).toBe(30);
  });
});
