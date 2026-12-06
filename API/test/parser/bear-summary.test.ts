import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import type { PageText, TextItem } from '../../src/domain/text.js';
import { readBearHarvest } from '../../src/infra/data/bear-harvest-files.js';
import { parseBearSummary, type BearSummaryRow } from '../../src/parser/bear-summary.js';

/** The text layer of DNR's 2024 and 2025 summary PDFs (`PdfSource.pages()`, rounded). */
const fixture = async (year: number): Promise<PageText[]> =>
  JSON.parse(await readFile(`test/fixtures/bear/summary-${String(year)}.json`, 'utf8')) as PageText[];

const committed = async (year: number) => {
  const seed = await readBearHarvest('seed');
  const season = seed?.seasons.find((s) => s.season === year);
  if (!seed || !season) throw new Error(`seed/bear-harvest-ga.json has no ${String(year)}`);
  return { seed, season };
};

/** Rows as the seed file spells them (DNR's "Dekalb" is Georgia's "DeKalb"). */
const asSeed = (rows: readonly BearSummaryRow[], key: 'county' | 'wma') =>
  rows.map((r) => ({ [key]: r.name === 'Dekalb' ? 'DeKalb' : r.name, female: r.female, male: r.male }));

/** The fixture with the items `drop` matches removed from its table page. */
const without = (pages: readonly PageText[], drop: (i: TextItem) => boolean): PageText[] =>
  pages.map((p) => (p.page === 1 ? { ...p, items: p.items.filter((i) => !drop(i)) } : p));

const near = (str: string, x: number, y: number) => (i: TextItem) =>
  i.str === str && Math.abs(i.x - x) < 2 && Math.abs(i.y - y) < 2;

describe('reading DNR’s bear harvest summary PDF', () => {
  it('reads every county and WMA of the 2025 summary as transcribed, and the zone chart', async () => {
    const { seed, season } = await committed(2025);
    const read = parseBearSummary(await fixture(2025));
    expect(read.season).toBe(2025);
    expect(asSeed(read.counties, 'county')).toEqual(season.counties);
    expect(asSeed(read.wmas, 'wma')).toEqual(season.wmas);
    expect(read.countySubtotal).toEqual(season.county_subtotal);
    expect(read.wmaSubtotal).toEqual(season.wma_subtotal);
    // Every year since 1979 adds up; the seed keeps 2019 on.
    expect(read.zones).toHaveLength(47);
    expect(read.zones.filter((z) => z.season >= 2019)).toEqual(seed.zones);
  });

  it('reads the 2024 summary, laid out differently (its boxes sit between the tables)', async () => {
    const { season } = await committed(2024);
    const read = parseBearSummary(await fixture(2024));
    expect(read.season).toBe(2024);
    expect(asSeed(read.counties, 'county')).toEqual(season.counties);
    expect(asSeed(read.wmas, 'wma')).toEqual(season.wmas);
    expect(read.wmas.map((w) => w.name)).toContain('Crockford-Pigeon Mountain'); // a name on two lines
    expect(read.countySubtotal).toEqual(season.county_subtotal);
    // The 2024 chart said 2021 north was 362; the 2025 chart revised it to 363.
    expect(read.zones.find((z) => z.season === 2021)).toEqual({ season: 2021, north: 362, central: 6, south: 136 });
  });

  it('leaves a row blank when a number is missing and no placement satisfies its sums', async () => {
    // Dawson 2025: 14 + 17 legal, 1 illegal female, 32 harvest, 3 road-killed, 35 in all.
    const pages = without(await fixture(2025), near('1', 197, 406));
    const read = parseBearSummary(pages);
    expect(read.counties.find((c) => c.name === 'Dawson')).toEqual({ name: 'Dawson', female: null, male: null });
    expect(read.counties.filter((c) => c.female === null)).toHaveLength(1);
  });

  it('without the subtotal row’s columns, keeps only rows with exactly one placement', async () => {
    // The county subtotal row loses a cell, so its columns can't be told; most rows then fit more
    // than one way (legal or illegal, female or male) and are left for staff.
    const pages = without(await fixture(2025), near('4', 354, 58));
    const read = parseBearSummary(pages);
    expect(read.countySubtotal).toEqual({ female: null, male: null });
    expect(read.counties.every((c) => c.female === null && c.male === null)).toBe(true);
    expect(read.wmas.filter((w) => w.female === null)).toEqual([]); // the WMA table is untouched

    // A WMA table without column edges: a full row has one placement, a two-number row has four.
    const item = (str: string, x: number, y: number): TextItem => ({
      str,
      x,
      y,
      width: 5 * str.length,
      height: 9,
      font: 'f',
    });
    const page: PageText = {
      page: 1,
      width: 600,
      height: 400,
      items: [
        item('2030 NORTH GEORGIA BLACK BEAR HARVEST SUMMARY', 100, 380),
        item('County', 10, 300),
        item('County SubTotal', 20, 100),
        item('WMA', 300, 300),
        item('Alpha', 290, 280),
        ...['1', '2', '3', '4', '10'].map((n, i) => item(n, 380 + i * 30, 280)),
        item('Beta', 290, 260),
        item('1', 410, 260),
        item('1', 500, 260),
        item('WMA SubTotal', 300, 100),
        ...['1', '3', '3', '4'].map((n, i) => item(n, 380 + i * 30, 100)),
      ],
    };
    const wmas = parseBearSummary([page]).wmas;
    expect(wmas).toEqual([
      { name: 'Alpha', female: 1, male: 2 },
      { name: 'Beta', female: null, male: null },
    ]);
  });
});
