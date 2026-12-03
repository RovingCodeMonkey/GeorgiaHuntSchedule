import { describe, expect, it } from 'vitest';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import { detectLegend, legendBox, resolveIcon } from '../../src/parser/legend.js';
import { loadPage } from '../helpers/fixtures.js';

describe('detectLegend', () => {
  const page = loadPage(34);
  const legend = detectLegend([page], georgiaProfile);

  it('learns every legend row from the page', () => {
    expect(legend.byFontGlyph.size).toBeGreaterThanOrEqual(13);
    expect(legend.entries.map((e) => e.glyph)).toEqual(
      expect.arrayContaining(['s', 'b', 'C', 'Q', 'a', 'HC', 'l', 'W', 'B', 'F', 'R', 'A', 'S']),
    );
  });

  it('distinguishes the quota "Q" from the antler-restricted "Q" by font', () => {
    const qEffects = [...legend.byFontGlyph].filter(([key]) => key.endsWith('|Q')).map(([, effect]) => effect);
    expect(qEffects).toEqual(expect.arrayContaining([{ kind: 'quota' }, { kind: 'tag', tag: 'Antler Restricted' }]));
    const quotaFont = [...legend.byFontGlyph].find(([, e]) => e.kind === 'quota')?.[0].split('|')[0] ?? '';
    const iconFont = [...legend.byFontGlyph].find(([k]) => k.endsWith('|b'))?.[0].split('|')[0] ?? '';
    expect(quotaFont).not.toBe(iconFont);
    expect(resolveIcon(legend, iconFont, 'Q')).toEqual({ kind: 'tag', tag: 'Antler Restricted' });
    expect(resolveIcon(legend, quotaFont, 'Q')).toEqual({ kind: 'quota' });
  });

  it('falls back to the profile legend when no legend is printed', () => {
    const fallback = detectLegend([loadPage(15)], georgiaProfile);
    expect(fallback.byFontGlyph.size).toBe(0);
    expect(resolveIcon(fallback, 'unknown-font', 'b')).toEqual({ kind: 'tag', tag: 'Bonus' });
  });

  it('reports the legend sidebar bounding box', () => {
    const box = legendBox(page);
    expect(box).not.toBeNull();
    expect(box?.maxX).toBeLessThan(200);
  });
});
