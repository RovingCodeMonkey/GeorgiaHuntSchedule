/**
 * Limits printed in a grouped paragraph column (the summary table's LIMITS & RESTRICTIONS):
 * one cell printed for a whole species band reaches every row of it, while a band printing
 * a cell beside each row gives each row only its own (docs/plans/2026-12-statewide-bag-notes.md).
 */
import { describe, expect, it } from 'vitest';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import type { DraftHunt } from '../../src/domain/hunt.js';
import { parseStatewide } from '../../src/parser/statewide.js';
import { paragraphsByRow } from '../../src/parser/table.js';
import { loadPages, range, type FixtureSet } from '../helpers/fixtures.js';

const DEER_LIMIT = '12 per season, Statewide. No more than 10 may be antlerless';
const YOUTH_NOTE = 'This season does not apply to public lands';

const booklets: [string, FixtureSet, number[]][] = [
  ['2026', 'pages', [15, 16, 18, 19]],
  ['2025', '2025', range(14, 20)],
  ['2024', '2024', range(14, 20)],
];

describe.each(booklets)('%s booklet: statewide limits', (_year, set, pages) => {
  const hunts = parseStatewide(loadPages(pages, set), georgiaProfile).hunts;
  const notes = (animal: string, location?: string, weapon?: string): string[] =>
    hunts
      .filter(
        (h: DraftHunt) =>
          h.animals.includes(animal) &&
          (!location || h.location_name === location) &&
          (!weapon || h.weapon_type === weapon),
      )
      .map((h) => h.bag_limit_notes);

  it('gives each small game row its own limit, never two copies', () => {
    for (const animal of ['Grouse', 'Rabbit', 'Squirrel', 'Raccoon']) {
      const found = notes(animal).filter((n) => /limit|per day/i.test(n));
      expect(found.length, animal).toBeGreaterThan(0);
      for (const note of found) expect(note, animal).not.toMatch(/(No limit|per day).*\1/);
    }
    expect(notes('Raccoon', 'Statewide (Public Lands)', 'Small Game Weapons')).toEqual(['No limit']);
  });

  it('keeps the youth turkey note on the youth season only', () => {
    expect(notes('Turkey', 'Statewide')).toEqual([expect.stringContaining(YOUTH_NOTE)]);
    for (const location of ['Statewide (Private Lands)', 'Statewide (WMAs, VPAs & National Forest)']) {
      const [note] = notes('Turkey', location);
      expect(note).toMatch(/^2 Gobblers per season/);
      expect(note).not.toContain(YOUTH_NOTE);
    }
  });

  it('still gives the deer limit printed once to every statewide deer row', () => {
    // The summary table's four deer rows (the extended archery county table prints no limits).
    const deer = hunts.filter(
      (h) =>
        h.animals.includes('Deer') &&
        ['Statewide', 'Extended Archery Counties'].includes(h.location_name) &&
        h.bag_limit_notes !== '',
    );
    expect(deer.map((h) => h.weapon_type)).toEqual(['Archery', 'Archery', 'Primitive Weapons', 'Firearms']);
    for (const h of deer) expect(h.bag_limit_notes).toContain(DEER_LIMIT);
  });
});

describe('2025 and 2026 booklets: Grouse prints "3 per day" beside each row', () => {
  it.each([
    ['pages', [15, 16, 18, 19]],
    ['2025', range(14, 20)],
  ] as const)('%s', (set, pages) => {
    const grouse = parseStatewide(loadPages([...pages], set), georgiaProfile).hunts.filter((h) =>
      h.animals.includes('Grouse'),
    );
    expect(grouse.map((h) => [h.weapon_type, h.bag_limit_notes])).toEqual([
      ['Small Game Weapons', '3 per day'],
      ['Falconry', '3 per day'],
    ]);
  });
});

describe('paragraphsByRow', () => {
  const row = (y: number, lastY = y) => ({ text: 'row', y, lastY, x: 0, width: 10 });
  const para = (text: string, top: number, bottom = top) => ({ text, top, bottom });
  const texts = (map: Map<number, { text: string }[]>) => [...map].map(([idx, list]) => [idx, list.map((p) => p.text)]);

  it('gives one paragraph to every row of the band', () => {
    const anchors = [row(100), row(85), row(70)];
    expect(texts(paragraphsByRow([0, 1, 2], [para('12 per season', 100, 60)], anchors))).toEqual([
      [0, ['12 per season']],
      [1, ['12 per season']],
      [2, ['12 per season']],
    ]);
  });

  it('gives each row its own paragraph when each sits beside its rows', () => {
    const anchors = [row(100), row(85), row(70, 62)];
    const youth = para('youth', 104, 96);
    const gobblers = para('gobblers', 85, 60);
    expect(texts(paragraphsByRow([0, 1, 2], [youth, gobblers], anchors))).toEqual([
      [0, ['youth']],
      [1, ['gobblers']],
      [2, ['gobblers']],
    ]);
  });

  it('keeps a merged cell whole when a paragraph sits beside no row', () => {
    const anchors = [row(100), row(85)];
    const paras = [para('limit', 100), para('note', 85), para('footnote below', 60)];
    expect(texts(paragraphsByRow([0, 1], paras, anchors))).toEqual([
      [0, ['limit', 'note', 'footnote below']],
      [1, ['limit', 'note', 'footnote below']],
    ]);
  });

  it('keeps a merged cell whole when a row has no paragraph beside it', () => {
    const anchors = [row(100), row(85), row(70)];
    const paras = [para('two per season', 104, 95), para('footnote', 74, 66)];
    expect(texts(paragraphsByRow([0, 1, 2], paras, anchors))).toEqual([
      [0, ['two per season', 'footnote']],
      [1, ['two per season', 'footnote']],
      [2, ['two per season', 'footnote']],
    ]);
  });
});
