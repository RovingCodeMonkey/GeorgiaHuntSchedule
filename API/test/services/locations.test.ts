import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import type { LocationType } from '../../src/domain/hunt.js';
import type { LocationInfo } from '../../src/domain/location.js';
import { publicLandsSeedFiles } from '../../src/infra/data/public-land-files.js';
import { seedFiles } from '../../src/infra/data/seed-files.js';
import { areaKey } from '../../src/parser/text.js';
import { landKeyOf, relinkRecords } from '../../src/services/hunt-land-links.js';
import { buildLocationIndex, listingNames } from '../../src/services/locations.js';
import { landTypeOf, seedLandInfos } from '../../src/services/public-lands.js';

const API_ROOT = join(import.meta.dirname, '..', '..');

const land = (name: string, locationType: LocationType | null = landTypeOf(name, georgiaProfile)): LocationInfo => ({
  name,
  key: areaKey(name),
  zones: [],
  counties: [],
  position: null,
  locationType,
});

const LANDS = [
  land('Oconee WMA'),
  land('Chattahoochee WMA'),
  land('Lake Seminole WMA'),
  land('Cedar Creek WMA'),
  land('Di-Lane Plantation WMA'),
  land('Chattahoochee National Forest East of I-75 (Outside of WMAS)', 'Federal Land'),
  land('Chattahoochee National Forest West of I-75 (Outside of WMAS)', 'Federal Land'),
  land('Clarks Hill WMA'),
  land('Untyped Tract', null),
];

const index = buildLocationIndex(LANDS, georgiaProfile.landLinks);
const found = (name: string, type?: LocationType): string | null => index.find(name, type)?.name ?? null;

describe('listingNames', () => {
  it('tries the whole name, then without each trailing bracket, nested ones whole', () => {
    expect(listingNames('Clarks Hill WMA – East (Field 1 (McDuffie)) (Archery)')).toEqual([
      'Clarks Hill WMA – East (Field 1 (McDuffie)) (Archery)',
      'Clarks Hill WMA – East (Field 1 (McDuffie))',
      'Clarks Hill WMA – East',
    ]);
  });

  it('leaves a name without a trailing bracket alone', () => {
    expect(listingNames('Oconee WMA')).toEqual(['Oconee WMA']);
    expect(listingNames('Unbalanced WMA)')).toEqual(['Unbalanced WMA)']);
  });
});

describe('buildLocationIndex', () => {
  it('matches exact and loose names', () => {
    expect(found('Oconee WMA', 'WMA')).toBe('Oconee WMA');
    expect(found('Di-Lane WMA', 'WMA')).toBe('Di-Lane Plantation WMA');
  });

  it('no longer links a name to a land that only shares its first words', () => {
    expect(found('Oconee National Forest', 'Federal Land')).toBeNull();
    expect(found('Oconee National Forest (Outside of WMAS)', 'Federal Land')).toBeNull();
    expect(found('Chattahoochee Bend State Park', 'State Park')).toBeNull();
    expect(found('Chattahoochee Fall Line WMA—Satellite Tracts', 'WMA')).toBeNull();
    expect(
      found('Lake Seminole/W.F. George Lake/G.W. Andrews Lake/ West Point Lake (USACE)', 'Federal Land'),
    ).toBeNull();
  });

  it('links each half of the national forest through the profile aliases', () => {
    expect(found('Chattahoochee National Forest (Outside of WMAs) (East of I-75)', 'Federal Land')).toBe(
      'Chattahoochee National Forest East of I-75 (Outside of WMAS)',
    );
    expect(found('Chattahoochee National Forest (Outside of WMAs) (West of I-75)', 'Federal Land')).toBe(
      'Chattahoochee National Forest West of I-75 (Outside of WMAS)',
    );
  });

  it('drops trailing brackets to find the land', () => {
    expect(found('Oconee WMA (Archery Only)', 'WMA')).toBe('Oconee WMA');
    expect(found('Clarks Hill WMA (Field 1 (McDuffie))', 'WMA')).toBe('Clarks Hill WMA');
  });

  it('links a sub-area to the land named before its dash, of the same type only', () => {
    expect(found('Cedar Creek— Little River Area', 'WMA')).toBe('Cedar Creek WMA');
    expect(found('Cedar Creek WMA - Little River Area (Quota)', 'WMA')).toBe('Cedar Creek WMA');
    expect(found('Cedar Creek WMA — Little River Area')).toBe('Cedar Creek WMA');
    expect(found('Cedar Creek WMA — Little River Area', 'Federal Land')).toBeNull();
    expect(found('Untyped Tract — North', 'Federal Land')).toBe('Untyped Tract');
  });

  it('never splits on a hyphen inside a word', () => {
    expect(found('Oconee-Lane Tract', 'WMA')).toBeNull();
    expect(found('Oconee - Lane Tract', 'WMA')).toBe('Oconee WMA');
  });

  it('links nothing for statewide and zone listings', () => {
    expect(landKeyOf(index, 'Statewide', 'Oconee WMA')).toBeNull();
    expect(landKeyOf(index, 'WMA', 'Oconee WMA')).toBe(areaKey('Oconee WMA'));
  });
});

describe('relinkRecords', () => {
  it('relinks booklet records, keeps staff rows and reports each listing once', () => {
    const records = [
      { location_type: 'Federal Land' as const, location_name: 'Oconee National Forest', publicLandKey: 'OCONEE WMA' },
      { location_type: 'Federal Land' as const, location_name: 'Oconee National Forest', publicLandKey: 'OCONEE WMA' },
      {
        location_type: 'Federal Land' as const,
        location_name: 'Oconee National Forest',
        publicLandKey: 'OCONEE WMA',
        origin: 'manual',
      },
      { location_type: 'WMA' as const, location_name: 'Oconee WMA', publicLandKey: 'OCONEE WMA' },
    ];
    const { records: out, changes } = relinkRecords(2026, records, index);
    expect(out.map((r) => r.publicLandKey)).toEqual([null, null, 'OCONEE WMA', 'OCONEE WMA']);
    expect(out[3]).toBe(records[3]);
    expect(changes).toEqual([
      {
        seasonStartYear: 2026,
        locationType: 'Federal Land',
        locationName: 'Oconee National Forest',
        before: 'OCONEE WMA',
        after: null,
      },
    ]);
  });
});

/**
 * Listings the committed seeds link to a land of another type, on purpose: renamed lands and the
 * booklet's own labels. Any other cross-type link is probably a wrong match.
 */
const CROSS_TYPE_LINKS = new Set([
  'VPA|Cochrans Creek VPA',
  'WMA|Tallapoosa River WMA',
  'WMA|Treat Mountain WMA',
  'Federal Land|Chattahoochee Fall Line WMA—Fort Perry Area',
  // The booklet calls the Corps' recreation area a state park.
  'State Park|Standing Boy State Park',
]);

describe('committed hunt seeds', () => {
  it('are linked by the current rule, and cross types only where known', async () => {
    const committed = await publicLandsSeedFiles(join(API_ROOT, 'seed')).read();
    if (!committed) throw new Error('seed/public-lands.json is missing');
    const typed = seedLandInfos(committed.seed);
    const csvIndex = buildLocationIndex(typed, georgiaProfile.landLinks);
    const typeOf = new Map(typed.map((l) => [l.key, l.locationType ?? null]));
    const seeds = seedFiles(join(API_ROOT, 'seed'));
    const stale: string[] = [];
    const crossed = new Set<string>();
    for (const year of await seeds.seasons()) {
      for (const r of (await seeds.read(year)).records) {
        if (r.origin === 'manual') continue;
        const key = landKeyOf(csvIndex, r.location_type, r.location_name);
        if (key !== r.publicLandKey) stale.push(`${String(year)} ${r.location_name}: ${String(r.publicLandKey)}`);
        const type = key === null ? null : typeOf.get(key);
        if (type != null && type !== r.location_type) crossed.add(`${r.location_type}|${r.location_name}`);
      }
    }
    expect(stale, 'run npm run relink-lands').toEqual([]);
    expect([...crossed].filter((c) => !CROSS_TYPE_LINKS.has(c))).toEqual([]);
  });
});
