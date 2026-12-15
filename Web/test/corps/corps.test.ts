import { describe, expect, it } from 'vitest';
import { corpsBody, isCorpsList, keyFromName, linesOf, orNull, withHunt, withoutProject } from '../../src/admin/corps';
import { asOfLabel, corpsHuntLabel, corpsLine, permitSentence } from '../../src/corps/corps';
import type { CorpsLandsSeed, CorpsProject } from '../../src/admin/corps';

const project: CorpsProject = {
  key: '',
  land: 'Allatoona Lake (USACE)',
  name: 'Allatoona Lake',
  phone: null,
  url: null,
  permit: { needed: 'yes', text: '$25 a season.', url: null },
  rules: [],
  hunts: [
    { animal: 'Deer', weapon: 'Archery', during: null, note: null },
    { animal: '  ', weapon: null, during: null, note: null },
  ],
  sources: [],
  as_of: '2026-12-15',
};
const list: CorpsLandsSeed = { format: 'ga-hunts/corps-lands/v1', projects: [project] };

describe('Corps wording', () => {
  it('says whether the project’s permit is needed', () => {
    expect(corpsLine(null)).toBeNull();
    expect(corpsLine({ permit: { needed: 'yes', text: null, url: null } })).toBe('Corps permit needed');
    expect(corpsLine({ permit: { needed: 'some', text: null, url: null } })).toBe('Corps permit needed in some areas');
    expect(corpsLine({ permit: { needed: 'unknown', text: null, url: null } })).toBe('Corps lake rules apply');
    expect(permitSentence(project)).toBe('You need the project’s hunting permit. $25 a season.');
  });

  it('names a project’s hunts and the rules’ date', () => {
    expect(corpsHuntLabel({ animal: 'Deer', weapon: 'Archery', during: null })).toBe('Deer: archery only');
    expect(corpsHuntLabel({ animal: 'Feral Hog', weapon: 'Archery', during: 'Deer' })).toBe(
      'Feral Hog: archery only, during deer season',
    );
    expect(corpsHuntLabel({ animal: 'Squirrel', weapon: null, during: null })).toBe('Squirrel: Georgia’s weapons');
    expect(asOfLabel('2026-12-15')).toBe('Rules as of Dec 15, 2026');
  });
});

describe('Corps form helpers', () => {
  it('tells the Corps list from other form inputs', () => {
    expect(isCorpsList(list)).toBe(true);
    expect(
      isCorpsList({
        kind: 'cwd',
        name: 'CWD',
        source_url: 'https://georgiawildlife.com/CWD',
        as_of: '2026-11-13',
        counties: [],
      }),
    ).toBe(false);
  });

  it('keys new projects from their name and leaves blank hunts out', () => {
    expect(keyFromName('J. Strom Thurmond Lake')).toBe('j-strom-thurmond-lake');
    expect(corpsBody(list).projects[0]).toMatchObject({
      key: 'allatoona-lake',
      hunts: [{ animal: 'Deer', weapon: 'Archery' }],
    });
    expect(withoutProject(list, 0).projects).toEqual([]);
    expect(withHunt(project, 0, { weapon: null }).hunts[0]?.weapon).toBeNull();
  });

  it('reads typed lines and blanks', () => {
    expect(linesOf(' a \n\n b\r\n')).toEqual(['a', 'b']);
    expect(orNull('  ')).toBeNull();
    expect(orNull(' x ')).toBe('x');
  });
});
