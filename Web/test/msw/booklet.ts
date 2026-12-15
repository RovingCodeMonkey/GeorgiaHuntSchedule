import { http, HttpResponse, type HttpHandler } from 'msw';
import type { BookletExcerptDto, ExcerptLine, HuntBookletDto, LandBookletDto } from '../../src/api/client';

const line = (kind: ExcerptLine['kind'], text: string, extra: Partial<ExcerptLine> = {}): ExcerptLine => ({
  kind,
  text,
  page: 30,
  box: null,
  ...extra,
});

/** Allatoona WMA's 2025 listing, as the API stores it (lines 6 and 7 are the firearms hunts). */
export const LISTING: BookletExcerptDto = {
  key: 'ALLATOONA WMA',
  page_from: 30,
  page_to: 30,
  body: {
    kind: 'listing',
    name: 'ALLATOONA WMA',
    location_type: 'WMA',
    lines: [
      line('title', 'ALLATOONA WMA'),
      line('icons', '', {
        icons: [
          { glyph: 'C', name: 'Youth Hunt' },
          { glyph: 'HC', name: 'Specialty Hunt' },
        ],
      }),
      line('info', '6,818 acres • 706.295.6041'),
      line('box', 'DEER & BEAR'),
      line('label', 'ARCHERY'),
      line('hunt', 'Sept. 13-Oct. 17'),
      line('label', 'FIREARMS'),
      line('hunt', 'Oct. 18-31', { icons: [{ glyph: 'HC', name: 'Specialty Hunt' }] }),
      line('hunt', 'Nov. 1-Jan. 1'),
      line('heading', 'AREA NOTES'),
      line('body', 'Firearms prohibited in U.S. Corps of Engineers developed campsites.'),
      line('heading', 'DIRECTIONS'),
      line('body', 'From Cartersville take HWY 20 east from I-75, 5.5 miles to check station.', { page: 31 }),
    ],
  },
};

/** A statewide zone table's excerpt (rows 0 and 1). */
export const TABLE: BookletExcerptDto = {
  key: 'table:15:0',
  page_from: 15,
  page_to: 15,
  body: {
    kind: 'table',
    title: 'YELLOW',
    headings: ['EQUIPMENT', 'STARTING', 'ENDING', 'OPPORTUNITY'],
    rows: [
      { cells: ['Archery', 'Sept. 13, 2025', 'Oct. 10, 2025', 'Either-Sex'], page: 15, box: null },
      { cells: ['Primitive Weapons', 'Oct. 11, 2025', 'Oct. 17, 2025', 'Either-Sex'], page: 15, box: null },
    ],
    notes: 'Firearms: see the zone map.',
  },
};

export function huntBooklet(overrides: Partial<HuntBookletDto> = {}): HuntBookletDto {
  return {
    season: 2025,
    file: '2025-2026 Hunting and Fishing Regulations.pdf',
    excerpt: LISTING,
    lines: [7],
    staff_edited: false,
    ...overrides,
  };
}

const notFound = (): Response =>
  HttpResponse.json({ error: { code: 'NOT_FOUND', message: 'No booklet excerpt', requestId: 'r1' } }, { status: 404 });

/**
 * `GET /api/hunts/:id/booklet` and `GET /api/public-lands/:id/booklet` from the given maps (by id);
 * a hunt not listed is a 404, a land not listed has no excerpts. `requests` records the hunt ids asked for.
 */
export function bookletHandlers(
  hunts: Record<number, HuntBookletDto> = {},
  lands: Record<number, LandBookletDto> = {},
  requests: number[] = [],
): HttpHandler[] {
  return [
    http.get('*/api/hunts/:id/booklet', ({ params }) => {
      const id = Number(params.id);
      requests.push(id);
      const body = hunts[id];
      return body ? HttpResponse.json(body) : notFound();
    }),
    http.get('*/api/public-lands/:id/booklet', ({ params, request }) => {
      const season = Number(new URL(request.url).searchParams.get('season'));
      const body: LandBookletDto = lands[Number(params.id)] ?? { season, file: null, excerpts: [] };
      return HttpResponse.json(body);
    }),
  ];
}
