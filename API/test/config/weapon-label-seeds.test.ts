/** The committed hunts: a weapon label ("ARCHERY & PRIMITIVE") is never read as a part of an area's name. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

interface SeedRecord {
  readonly location_name: string;
  readonly animal: string;
  readonly weapon_type: string;
  readonly start_date: string | null;
  readonly end_date: string | null;
  readonly source_text: string;
}

function seedRecords(year: number): SeedRecord[] {
  const file = readFileSync(new URL(`../../seed/hunts-${String(year)}.json`, import.meta.url), 'utf8');
  return (JSON.parse(file) as { records: SeedRecord[] }).records;
}

describe('committed hunt seeds', () => {
  it.each([2023, 2024, 2025, 2026])('names no area after a weapon label (%i)', (year) => {
    const labelled = seedRecords(year).filter((r) => /\((archery|primitive|firearms)\b[^)]*\)$/i.test(r.location_name));
    expect([...new Set(labelled.map((r) => r.location_name))]).toEqual([]);
  });

  it("gives a label's state season its own weapon's dates, and archery only the whole season (2023)", () => {
    const deer = (area: string, weapon: string): (string | null)[][] =>
      seedRecords(2023)
        .filter((r) => r.location_name === area && r.animal === 'Deer' && r.weapon_type === weapon)
        .map((r) => [r.start_date, r.end_date]);
    expect(deer('Clarks Hill WMA - East', 'Primitive Weapons')).toEqual([['2023-10-14', '2023-10-20']]);
    expect(deer('Yuchi WMA', 'Archery')).toEqual([['2023-09-09', '2023-10-13']]);
    // "State seasons; archery only."
    expect(deer('Montezuma Bluffs WMA', 'Archery')).toEqual([
      ['2023-09-09', '2023-10-13'],
      ['2023-10-14', '2023-10-20'],
      ['2023-10-21', '2024-01-14'],
    ]);
  });

  it.each([2023, 2024, 2025, 2026])('stores no firearms deer hunt from a line that says archery only (%i)', (year) => {
    const wrong = seedRecords(year).filter(
      (r) => r.animal === 'Deer' && r.weapon_type !== 'Archery' && /\barchery only\b/i.test(r.source_text),
    );
    expect([...new Set(wrong.map((r) => r.location_name))]).toEqual([]);
  });

  it('keeps the state season printed beside dates (Oconee 2023, Ohoopee Dunes North 2024)', () => {
    const archery = (year: number, area: string): (string | null)[][] =>
      seedRecords(year)
        .filter((r) => r.location_name === area && r.animal === 'Deer' && r.weapon_type === 'Archery')
        .map((r) => [r.start_date, r.end_date])
        .sort();
    expect(archery(2023, 'Oconee WMA')).toEqual([
      ['2023-09-09', '2023-10-13'],
      ['2023-12-01', '2024-01-14'],
    ]);
    expect(archery(2024, 'Ohoopee Dunes North WMA')).toEqual([
      ['2024-09-14', '2024-10-11'],
      ['2024-12-08', '2025-01-12'],
    ]);
  });

  const datesOf = (year: number, area: string, animal: string): (string | null)[][] =>
    seedRecords(year)
      .filter((r) => r.location_name === area && r.animal === animal)
      .map((r) => [r.start_date, r.end_date]);

  it('keeps a state season within the limit printed beside it', () => {
    expect(datesOf(2026, 'Flint River WMA', 'Quail')).toEqual([['2026-11-14', '2027-02-28']]);
    expect(datesOf(2025, 'Flint River WMA', 'Quail')).toEqual([['2025-11-16', '2026-02-28']]);
    expect(datesOf(2026, 'Conasauga River WMA', 'Duck')).toEqual([['2027-01-01', '2027-01-31']]);
    expect(datesOf(2025, 'Richmond Hill WMA', 'Deer')).not.toContainEqual(['2025-10-04', '2025-10-05']);
    for (const [year, area] of [
      [2023, 'Tallulah Gorge WMA'],
      [2024, 'Tallulah Gorge WMA'],
      [2024, 'Elbert County WMA'],
    ] as const) {
      const ends = datesOf(year, area, 'Deer').map(([, end]) => end ?? '');
      expect(ends.sort().at(-1)).toBe(`${String(year + 1)}-01-01`);
    }
  });

  it("keeps to an area's own quail days, and out of what its notes close (2026)", () => {
    expect(datesOf(2026, 'John’s Mountain WMA', 'Quail')).toEqual([['2027-01-02', '2027-01-31']]);
    expect(datesOf(2026, 'Chattahoochee Fall Line WMA—Almo, Ft. Perry, Hilliard', 'Quail')).toEqual(
      ['2026-12-12', '2026-12-26', '2027-01-09', '2027-01-21'].map((day) => [day, day]),
    );
    for (const area of ['Elmodel WMA', 'Featherfield WMA', 'Upatoi Natural Area', 'Doerun Pitcherplant Bog WMA']) {
      expect([area, ...datesOf(2026, area, 'Fox'), ...datesOf(2026, area, 'Bobcat')]).toEqual([area]);
      expect(datesOf(2026, area, 'Rabbit')).toHaveLength(1);
    }
  });

  it("opens waterfowl at Clybel only on the area's small game dates (2026)", () => {
    expect(datesOf(2026, 'Clybel WMA', 'Duck')).toEqual([
      ['2026-11-22', '2026-11-29'],
      ['2026-12-13', '2027-01-07'],
      ['2027-01-11', '2027-01-31'],
    ]);
  });

  it('keeps the two 2026 hunts only Gemini could read', () => {
    expect(datesOf(2026, 'Redlands WMA', 'Coyote')).toEqual([['2027-05-16', '2027-05-31']]);
    const island = 'Altamaha WMA— Waterfowl Management Area (Butler Island)';
    expect(datesOf(2026, island, 'Waterfowl')).toContainEqual([null, null]);
  });

  it('gives Germany Creek its two state seasons and its own firearms dates (2025)', () => {
    const deer = seedRecords(2025).filter((r) => r.location_name === 'Germany Creek WMA' && r.animal === 'Deer');
    expect(deer.map((r) => [r.weapon_type, r.start_date, r.end_date])).toEqual([
      ['Archery', '2025-09-13', '2025-10-10'],
      ['Primitive Weapons', '2025-10-11', '2025-10-17'],
      ['Firearms', '2025-10-18', '2026-01-01'],
    ]);
  });
});
