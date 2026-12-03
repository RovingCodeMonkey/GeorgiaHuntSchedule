import { uprightItems, type PageText } from '../domain/text.js';

const FOOTER_BAND = 0.045;
const HEADER_BAND = 0.06;
const WRAP_GAP = 10.5;

/**
 * Reads area names from a property index page ("ICON # | LOCATION NAME | PAGE #").
 * Names are the mixed-case items; wrapped names are joined when a line ends
 * with a continuation character. Used only as a coverage checklist.
 */
export function parsePropertyIndex(page: PageText): string[] {
  const top = page.height * (1 - HEADER_BAND);
  const bottom = page.height * FOOTER_BAND;
  const upright = uprightItems(page.items);
  const heights = upright.map((i) => i.height).sort((a, b) => a - b);
  const titleHeight = (heights[Math.floor(heights.length / 2)] ?? 0) * 1.4;
  const names = upright
    .filter(
      (i) => i.y < top && i.y > bottom && i.height <= titleHeight && /[a-z]/.test(i.str) && /[A-Za-z]{3}/.test(i.str),
    )
    .sort((a, b) => a.x - b.x || b.y - a.y);

  const merged: { text: string; x: number; y: number }[] = [];
  for (const item of names) {
    const prev = merged.at(-1);
    const text = item.str.trim();
    const unclosed = (prev?.text.split('(').length ?? 0) > (prev?.text.split(')').length ?? 0);
    const continues = prev !== undefined && (/[,&/-]$/.test(prev.text) || unclosed);
    if (prev && continues && Math.abs(prev.x - item.x) < 3 && prev.y - item.y <= WRAP_GAP) {
      prev.text = `${prev.text} ${text}`;
      prev.y = item.y;
    } else {
      merged.push({ text, x: item.x, y: item.y });
    }
  }
  return merged.map((m) => m.text);
}
