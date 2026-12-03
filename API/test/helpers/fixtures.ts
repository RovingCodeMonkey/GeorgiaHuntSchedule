import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { PageText } from '../../src/domain/text.js';

const FIXTURE_ROOT = join(import.meta.dirname, '..', 'fixtures');

/**
 * Booklet fixtures: positioned text captured with `npm run dump-text`.
 * "pages" holds selected 2026–2027 pages; "2025", "2024", "2023" hold full older booklets.
 */
export type FixtureSet = 'pages' | '2025' | '2024' | '2023';

/** Loads one page of a fixture set (default: the 2026–2027 booklet). */
export function loadPage(page: number, set: FixtureSet = 'pages'): PageText {
  const file = join(FIXTURE_ROOT, set, `page-${String(page).padStart(3, '0')}.json`);
  return JSON.parse(readFileSync(file, 'utf8')) as PageText;
}

export function loadPages(pages: readonly number[], set: FixtureSet = 'pages'): PageText[] {
  return pages.map((p) => loadPage(p, set));
}

/** Inclusive page range helper: range(30, 32) → [30, 31, 32]. */
export function range(from: number, to: number): number[] {
  return Array.from({ length: to - from + 1 }, (_, i) => from + i);
}
