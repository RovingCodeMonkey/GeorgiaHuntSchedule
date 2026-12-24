/** The committed hunts: a weapon label ("ARCHERY & PRIMITIVE") is never read as a part of an area's name. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

interface SeedRecord {
  readonly location_name: string;
  readonly animal: string;
  readonly weapon_type: string;
  readonly start_date: string | null;
  readonly end_date: string | null;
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

  it('gives Germany Creek its two state seasons and its own firearms dates (2025)', () => {
    const deer = seedRecords(2025).filter((r) => r.location_name === 'Germany Creek WMA' && r.animal === 'Deer');
    expect(deer.map((r) => [r.weapon_type, r.start_date, r.end_date])).toEqual([
      ['Archery', '2025-09-13', '2025-10-10'],
      ['Primitive Weapons', '2025-10-11', '2025-10-17'],
      ['Firearms', '2025-10-18', '2026-01-01'],
    ]);
  });
});
