/** The season pages' facts and sentences, on the committed 2026 hunts. */
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import type { SeasonDays } from '../../src/domain/season-pages.js';
import { plainText } from '../../src/domain/season-summary.js';
import type { Stores } from '../../src/domain/stores.js';
import { NOT_SPECIFIED } from '../../src/domain/vocabulary.js';
import { seedFiles } from '../../src/infra/data/seed-files.js';
import { rebuildAllHogHunts } from '../../src/services/feral-hogs.js';
import { seasonAnimal, seasonPage, type SeasonPageFacts } from '../../src/services/season-pages.js';
import { memoryStores } from '../helpers/stores.js';

const SEED = resolve(import.meta.dirname, '../../seed');

interface SeedLand {
  readonly name: string;
  readonly type: 'WMA';
  readonly counties: string[];
  readonly zones: string[];
}

describe('the season pages', () => {
  let stores: Stores;
  const pages = new Map<string, SeasonPageFacts>();

  beforeAll(async () => {
    stores = memoryStores();
    const { lands } = JSON.parse(await readFile(join(SEED, 'public-lands.json'), 'utf8')) as { lands: SeedLand[] };
    await stores.publicLands.upsertLands(
      lands.map((l) => ({
        name: l.name,
        locationType: l.type,
        zones: l.zones,
        counties: l.counties,
        position: null,
      })),
    );
    await stores.hunts.importSeason(await seedFiles(SEED).read(2026));
    await rebuildAllHogHunts(stores, georgiaProfile.feralHogs);
    for (const animal of georgiaProfile.seasonAnimals) {
      pages.set(animal.key, await seasonPage(stores, georgiaProfile, animal, 2026));
    }
    // A whole year's file: about 5 s, more on a busy computer.
  }, 60_000);
  afterAll(() => stores.close());

  const pageOf = (key: string): SeasonPageFacts => {
    const page = pages.get(key);
    if (!page) throw new Error(`no ${key}`);
    return page;
  };
  const said = (key: string): string => plainText(pageOf(key).summary.current);
  const areaOf = (key: string, name: string) => {
    const area = pageOf(key).areas.find((a) => a.name === name);
    if (!area) throw new Error(`no ${name}`);
    return area;
  };
  const days = ({ from, to, rules, varies }: SeasonDays) => [from, to, rules.join(', '), varies];

  it.each([
    [
      'deer',
      'Deer season opens with archery on September 12, 2026, then primitive weapons on October 10 and firearms on ' +
        'October 17. The Green and Magenta zones also have firearms hunting October 3 to 4 (antlerless only). ' +
        'Firearms season closes January 10, 2027 in most zones and January 15 in the Magenta Zone.',
    ],
    [
      'turkey',
      'Turkey season runs March 27 to May 15, 2027 on private lands and April 3 to May 15 on WMAs, VPAs and ' +
        'National Forest.',
    ],
    [
      'bear',
      'Bear season dates depend on the zone: September 12, 2026 to January 10, 2027 in the Northern Zone; ' +
        'September 17 to 19, 2026, September 24 to 26, October 1 to 3 and October 8 to 10 in the Southern Zone; ' +
        'December 19 in the Central Zone.',
    ],
    [
      'dove',
      'Dove season runs September 5 to October 11, 2026, November 21 to 29 and December 19 to January 31, 2027 ' +
        'statewide.',
    ],
    [
      'ducks',
      'Duck, merganser and coot season runs November 21 to 29, 2026 and December 12 to January 31, 2027 statewide.',
    ],
    ['quail', 'Quail season runs November 14, 2026 to February 28, 2027 statewide.'],
    ['rabbit', 'Rabbit season runs November 14, 2026 to February 28, 2027 statewide.'],
    ['squirrel', 'Squirrel season runs August 15, 2026 to February 28, 2027 statewide.'],
  ])('answer when the season is: %s', (key, sentence) => {
    expect(said(key)).toBe(sentence);
  });

  it('say that hogs have no statewide dates, and where and when they may be taken', () => {
    expect(said('feral-hog')).toMatch(
      /^We have no statewide dates for feral hog hunting\. \d+ public areas have it between August \d+, 2026 and \w+ \d+, 2027, mostly during the areas’ other seasons\.$/,
    );
  });

  it('speak of a season that is over in the past, and mark the dates', () => {
    const { ended } = pageOf('turkey').summary;
    expect(plainText(ended)).toContain('Turkey season ran March 27');
    expect(ended.filter((p) => p.strong).map((p) => p.text)).toEqual(['March 27 to May 15, 2027', 'April 3 to May 15']);
  });

  it('give deer by zone, saying where the rules change within a season', () => {
    const { zones, statewide } = pageOf('deer');
    expect(zones?.weapons).toEqual(['Archery', 'Primitive Weapons', 'Firearms']);
    expect(zones?.rows.map((r) => r.zone)).toEqual(['Yellow', 'Green', 'Cyan', 'Magenta', 'Orange', 'Gray']);
    const row = (zone: string) => zones?.rows.find((r) => r.zone === zone)?.cells.map((c) => c.map(days));
    expect(row('Green')?.[2]).toEqual([
      ['2026-10-03', '2026-10-04', 'Antlerless Only', false],
      ['2026-10-17', '2027-01-10', 'Either-Sex', false],
    ]);
    // Buck only on some days and either sex on others.
    expect(row('Yellow')?.[2]).toEqual([['2026-10-17', '2027-01-10', '', true]]);
    expect(row('Gray')?.slice(1)).toEqual([[], []]);
    // The whole state's rows only sum the zones up; the counties with dates of their own stay.
    expect([...new Set(statewide.map((l) => l.place))].sort()).toEqual([
      'Dog-Deer Permit Counties',
      'Extended Archery Counties',
    ]);
    expect(zones?.notes.join(' ')).toContain('12 per season');
  });

  it('list every area with a hunt of the animal, and no two hunts’ rules as one', async () => {
    for (const animal of georgiaProfile.seasonAnimals) {
      const { lands } = await stores.hunts.locationSummary({
        animals: animal.animals,
        seasonStartYears: [2026],
        scope: 'public',
      });
      const listed = pageOf(animal.key).areas.flatMap((a) => (a.id === null ? [] : [a.id]));
      expect(new Set(listed), animal.key).toEqual(new Set(lands.map((l) => l.publicLandId)));
      expect(listed, animal.key).toHaveLength(new Set(listed).size);
    }
    expect(areaOf('turkey', 'B. F. Grant WMA').lines.map((l) => l.days.map(days))).toEqual([
      [
        ['2027-04-03', '2027-04-09', 'Youth', false],
        ['2027-04-10', '2027-04-16', 'Quota: 80', false],
        ['2027-04-17', '2027-05-15', '', false],
      ],
    ]);
  });

  it.each(georgiaProfile.seasonAnimals.map((a) => a.key))('give the same days as the search does: %s', async (key) => {
    const animal = seasonAnimal(georgiaProfile, key);
    const { hunts } = await stores.hunts.searchHunts(
      { animals: animal?.animals ?? [], seasonStartYears: [2026], scope: 'public' },
      { limit: 20_000 },
    );
    const found = hunts.map((h) =>
      [h.publicLandId ?? h.location_name, h.animal, h.weapon_type, h.start_date, h.end_date].join(' '),
    );
    const told = (pages.get(key)?.areas ?? []).flatMap((area) =>
      area.lines.flatMap((l) =>
        l.days.map((d) => [area.id ?? area.name, l.animal, l.weapon ?? NOT_SPECIFIED, d.from, d.to].join(' ')),
      ),
    );
    expect(found.length).toBeGreaterThan(0);
    expect([...new Set(told)].sort()).toEqual([...new Set(found)].sort());
  });

  it('are found by their name in the address only', () => {
    expect(seasonAnimal(georgiaProfile, 'Feral-Hog')?.label).toBe('Feral hog');
    expect(seasonAnimal(georgiaProfile, 'fox')).toBeNull();
  });
});
