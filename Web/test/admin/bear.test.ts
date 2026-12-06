import { describe, expect, it } from 'vitest';
import {
  blankBearSummary,
  blankRows,
  isBearSummary,
  pasteCounts,
  tableSums,
  withCount,
  withoutWma,
  withSubtotal,
  withWma,
  type BearSummaryInput,
} from '../../src/admin/bear';
import { isCwdList } from '../../src/admin/cwd';
import { isMastRoutes, isMastSurvey } from '../../src/admin/mast';
import { isRutMap } from '../../src/admin/rut';

const TAB = String.fromCharCode(9);

const season2025: BearSummaryInput = {
  season: 2025,
  pdf: 'https://georgiawildlife.com/bear-2025.pdf',
  county_table: 'all',
  county_subtotal: { female: 3, male: 4 },
  wma_subtotal: { female: 1, male: 1 },
  counties: [
    { county: 'Union', female: 2, male: 3 },
    { county: 'DeKalb', female: 1, male: 1 },
  ],
  wmas: [{ wma: "Coosawattee - Carter's Lake", female: 1, male: 1 }],
  zones: [{ season: 2025, north: 326, central: 7, south: 157 }],
};

describe('bear harvest summary form helpers', () => {
  it('tells a bear summary from the other forms’ inputs', () => {
    expect([isBearSummary(season2025), isMastSurvey(season2025), isMastRoutes(season2025)]).toEqual([
      true,
      false,
      false,
    ]);
    expect([isRutMap(season2025), isCwdList(season2025)]).toEqual([false, false]);
  });

  it('starts a new season from the latest one’s names with nothing typed', () => {
    const blank = blankBearSummary(2026, season2025);
    expect(blank).toEqual({
      season: 2026,
      pdf: '',
      county_table: 'all',
      county_subtotal: { female: null, male: null },
      wma_subtotal: { female: null, male: null },
      counties: [
        { county: 'Union', female: null, male: null },
        { county: 'DeKalb', female: null, male: null },
      ],
      wmas: [{ wma: "Coosawattee - Carter's Lake", female: null, male: null }],
    });
    expect(blankRows(blank, 'counties')).toEqual(['Union', 'DeKalb']);
    expect(tableSums(blank, 'counties')).toEqual({ female: 0, male: 0, matches: null });
  });

  it('sums each table against its SubTotal row as cells are typed', () => {
    expect(tableSums(season2025, 'counties')).toEqual({ female: 3, male: 4, matches: true });
    const off = withCount(season2025, 'counties', 1, 'male', 2);
    expect(tableSums(off, 'counties')).toEqual({ female: 3, male: 5, matches: false });
    expect(tableSums(withSubtotal(off, 'counties', 'male', 5), 'counties').matches).toBe(true);
    expect(blankRows(withCount(season2025, 'wmas', 0, 'female', null), 'wmas')).toEqual([
      "Coosawattee - Carter's Lake",
    ]);
    const added = withWma(season2025, ' Pine Log ');
    expect(added.wmas.at(-1)).toEqual({ wma: 'Pine Log', female: null, male: null });
    expect(withoutWma(added, 1).wmas).toEqual(season2025.wmas);
  });

  it('fills rows from spreadsheet lines, matching names loosely across both tables', () => {
    const blank = blankBearSummary(2026, season2025);
    const text = [
      ['County', 'Female', 'Male'].join(TAB),
      ['union', '4', '5'].join(TAB),
      ['Dekalb', '0', ''].join(TAB),
      ['Coosawattee - Carters Lake', '2', '1'].join(TAB),
      ['Atlantis', '1', '1'].join(TAB),
      '',
    ].join('\r\n');
    const result = pasteCounts(blank, text);
    expect(result.filled).toBe(3);
    expect(result.unknown).toEqual(['Atlantis']);
    expect(result.summary.counties).toEqual([
      { county: 'Union', female: 4, male: 5 },
      { county: 'DeKalb', female: 0, male: null },
    ]);
    expect(result.summary.wmas).toEqual([{ wma: "Coosawattee - Carter's Lake", female: 2, male: 1 }]);
    expect(pasteCounts(blank, 'Union,4,many').unknown).toEqual(['Union']);
  });
});
