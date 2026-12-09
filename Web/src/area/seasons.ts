/** The area page's seasons: request, sections around today, booklet pages and notes. Pure. */
import type { HuntDto } from '../api/client';
import type { MarkView } from '../marks/marks';
import { huntTitle } from '../search/format';
import type { ApiSearchBody } from '../search/request';
import type { SearchState } from '../search/schema';
import { formatSort } from '../search/sort';

/**
 * Every hunt of one land in one hunt year (any dates), soonest first. The API allows 1,000 a page.
 * `marks` (signed in: the "My marks" choice, plus Ignored so the page can count what it hides) keeps
 * only the user's hunts with those marks.
 */
export function areaHuntsBody(publicLandId: number, season: number, marks?: readonly MarkView[]): ApiSearchBody {
  const body: ApiSearchBody = {
    season: [String(season)],
    public_land: [String(publicLandId)],
    sort: formatSort([{ key: 'start_date', descending: false }]),
    limit: 1000,
    offset: 0,
  };
  if (marks) body.marks = [...marks];
  return body;
}

/**
 * The land's feral hog hunts in one hunt year: the booklet's own and those DNR's rule makes from the
 * other seasons (the API shows rule-made ones only when the hog animal is searched).
 */
export function areaHogHuntsBody(
  publicLandId: number,
  season: number,
  hogAnimal: string,
  marks?: readonly MarkView[],
): ApiSearchBody {
  return { ...areaHuntsBody(publicLandId, season, marks), animal: [hogAnimal] };
}

/** The search page filtered to this land and year, at any date. */
export function areaSearchLink(publicLandId: number, season: number | undefined): SearchState {
  return { public_land: [publicLandId], season, when: 'any' };
}

export interface SeasonSections {
  /** Open today. */
  readonly open: HuntDto[];
  /** Starting after today, soonest first. */
  readonly upcoming: HuntDto[];
  /** Ended before today. */
  readonly past: HuntDto[];
  /** No dates in the booklet. */
  readonly undated: HuntDto[];
}

/** Splits a year's hunts around `today` (ISO dates compare as text). */
export function seasonSections(hunts: readonly HuntDto[], today: string): SeasonSections {
  const sections: SeasonSections = { open: [], upcoming: [], past: [], undated: [] };
  const byStart = [...hunts].sort((a, b) => (a.start_date ?? '').localeCompare(b.start_date ?? '') || a.id - b.id);
  for (const h of byStart) {
    if (h.start_date === null || h.end_date === null) sections.undated.push(h);
    else if (h.end_date < today) sections.past.push(h);
    else if (h.start_date > today) sections.upcoming.push(h);
    else sections.open.push(h);
  }
  return sections;
}

/** The booklet pages the hunts come from, ascending. */
export function bookletPages(hunts: readonly Pick<HuntDto, 'source_page'>[]): number[] {
  return [...new Set(hunts.map((h) => h.source_page))].sort((a, b) => a - b);
}

/** "Booklet page 37" / "Booklet pages 37–38" / "Booklet pages 12, 37"; null without hunts. */
export function bookletPagesLabel(pages: readonly number[]): string | null {
  const [first] = pages;
  if (first === undefined) return null;
  if (pages.length === 1) return `Booklet page ${String(first)}`;
  const last = pages.at(-1) ?? first;
  const consecutive = last - first === pages.length - 1;
  return `Booklet pages ${consecutive ? `${String(first)}–${String(last)}` : pages.join(', ')}`;
}

export interface BookletNote {
  readonly text: string;
  /** The hunts it is printed with, as "Deer · Archery", in order. */
  readonly hunts: string[];
}

/** Each distinct bag-limit note in the area's hunts, with the hunts that carry it. */
export function bookletNotes(hunts: readonly HuntDto[]): BookletNote[] {
  const notes = new Map<string, string[]>();
  for (const h of hunts) {
    const text = h.bag_limit_notes.trim();
    if (!text) continue;
    const titles = notes.get(text) ?? [];
    const title = huntTitle(h);
    if (!titles.includes(title)) titles.push(title);
    notes.set(text, titles);
  }
  return [...notes].map(([text, titles]) => ({ text, hunts: titles }));
}

/**
 * A driving-directions link to the land's map point. It names only the destination: the user's own
 * location never goes into it.
 */
export function directionsUrl(point: { readonly lat: number; readonly lon: number }): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${point.lat.toFixed(5)},${point.lon.toFixed(5)}`;
}
