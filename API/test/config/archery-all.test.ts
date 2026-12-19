import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import { BookletSeedSchema } from '../../src/domain/booklet.js';

/**
 * Which archery-only areas the notes make archery only for every animal (`archeryAllText`), in every committed
 * booklet. A changed note in a new booklet shows up here before it changes weapons silently.
 */
const EXPECTED = [
  'Bartram Forest WMA',
  'Camp Thunder VPA',
  'Echeconnee Creek WMA',
  'Morgan Lake WMA',
  'Rum Creek WMA— Berry Creek Area',
];

function allSpeciesAreas(year: number): string[] {
  const text = readFileSync(new URL(`../../seed/booklet-${String(year)}.json`, import.meta.url), 'utf8');
  const seed = BookletSeedSchema.parse(JSON.parse(text));
  const names: string[] = [];
  for (const excerpt of seed.excerpts) {
    if (excerpt.body.kind !== 'listing') continue;
    const own = excerpt.body.lines.filter((l) => l.copied !== true);
    const tagged = own.some(
      (l) => /^archery only area\b/i.test(l.text.trim()) || (l.icons ?? []).some((i) => /archery only/i.test(i.name)),
    );
    const notes = own
      .filter((l) => l.kind === 'body')
      .map((l) => l.text)
      .join(' ');
    if (tagged && georgiaProfile.listings.archeryAllText.test(notes)) names.push(excerpt.body.name);
  }
  return names.sort();
}

describe('archeryAllText on the committed booklets', () => {
  it.each([2023, 2024, 2025, 2026])('picks the same five areas in %i', (year) => {
    expect(allSpeciesAreas(year)).toEqual(EXPECTED);
  });

  it('leaves out notes about a part of the area or about deer alone', () => {
    const re = georgiaProfile.listings.archeryAllText;
    expect(re.test('Area west of Cowpen Swamp is archery only for all species, open during…')).toBe(false);
    expect(re.test('The archery-only area is archery only for all species.')).toBe(false);
    expect(re.test('Archery only area is archery equipment for all species.')).toBe(false);
    expect(re.test('No firearms hunting within designated archery-only areas.')).toBe(false);
    expect(re.test('No firearms deer hunting but legal firearms permitted for turkey.')).toBe(false);
    expect(re.test('No firearms hunting is allowed.')).toBe(true);
    expect(re.test('State Season Archery only for all species,The operation of…')).toBe(true);
    expect(re.test('Archery Only, No firearms.')).toBe(true);
  });
});
