import { describe, expect, it } from 'vitest';
import {
  ASK_COOLDOWN_MS,
  MIN_ACCOUNT_AGE_DAYS,
  MIN_TRIP_MEMBERS_FOR_NEARBY,
  NEARBY_RADIUS_MILES,
  audienceCountLabel,
  checkNearbyEligibility,
  decodeSightingMeta,
  distanceMiles,
  encodeSightingMeta,
  formatNearbyVehicle,
  lastThreeOfTag,
  sightingSentence,
  type NearbyEligibilityFacts,
} from '../../src/domain/nearby.js';

const DAY_MS = 24 * 60 * 60_000;

const okFacts = (overrides: Partial<NearbyEligibilityFacts> = {}): NearbyEligibilityFacts => ({
  enabled: true,
  isTold: true,
  optedIn: true,
  goingMembersCount: MIN_TRIP_MEMBERS_FOR_NEARBY,
  accountAgeMs: MIN_ACCOUNT_AGE_DAYS * DAY_MS,
  hasOwnPhonePlaceInArea: true,
  askedWithin24h: false,
  askedForThisOverdue: false,
  ...overrides,
});

describe('nearby domain helpers', () => {
  it('computes great-circle distance in statute miles', () => {
    expect(distanceMiles({ lat: 33.749, lon: -84.388 }, { lat: 33.749, lon: -84.388 })).toBeCloseTo(0, 5);
    // ~1 degree of latitude is ~69.05 miles
    const miles = distanceMiles({ lat: 33.0, lon: -84.0 }, { lat: 34.0, lon: -84.0 });
    expect(miles).toBeGreaterThan(68);
    expect(miles).toBeLessThan(70);
    // ~0.12 degrees latitude is inside the 10-mile radius cap
    expect(distanceMiles({ lat: 33.0, lon: -84.0 }, { lat: 33.12, lon: -84.0 })).toBeLessThan(NEARBY_RADIUS_MILES);
    // ~0.2 degrees latitude is outside the 10-mile radius cap
    expect(distanceMiles({ lat: 33.0, lon: -84.0 }, { lat: 33.2, lon: -84.0 })).toBeGreaterThan(NEARBY_RADIUS_MILES);
  });

  it('redacts license tags shorter than 4 alphanumeric chars and keeps only the last 3', () => {
    expect(lastThreeOfTag('ABC 1234')).toBe('234');
    expect(lastThreeOfTag('ab-9x')).toBe('B9X');
    expect(lastThreeOfTag('ABC')).toBeNull();
    expect(lastThreeOfTag('12')).toBeNull();
    expect(lastThreeOfTag('')).toBeNull();
  });

  it('formats sanitised vehicle descriptions without leaking full tags', () => {
    expect(formatNearbyVehicle('White Ford F-150', 'GA-12345')).toBe('White Ford F-150, tag ending 345');
    expect(formatNearbyVehicle('White Ford F-150', 'ABC')).toBe('White Ford F-150');
    expect(formatNearbyVehicle('', 'WXYZ')).toBe('Tag ending XYZ');
    expect(formatNearbyVehicle('', 'AB')).toBe('');
  });

  it('formats audience counts clearly', () => {
    expect(audienceCountLabel(0, 0)).toBe('No one else opted in nearby');
    expect(audienceCountLabel(1, 0)).toBe('1 other group');
    expect(audienceCountLabel(2, 0)).toBe('2 other groups');
    expect(audienceCountLabel(0, 1)).toBe('1 hunter');
    expect(audienceCountLabel(2, 3)).toBe('2 other groups and 3 hunters');
  });

  it('encodes/decodes sighting metadata and builds sighting sentences', () => {
    expect(decodeSightingMeta(encodeSightingMeta('person', 'Will'))).toEqual({ saw: 'person', who: 'Will' });
    expect(decodeSightingMeta(encodeSightingMeta('vehicle', 'Maya'))).toEqual({ saw: 'vehicle', who: 'Maya' });
    expect(sightingSentence('person', 'Sam', 'Will', 'Gate 4')).toBe('Another group (Will) saw Sam at Gate 4');
    expect(sightingSentence('vehicle', 'Sam', 'Will', '')).toBe('Another group (Will) saw the vehicle');
    expect(sightingSentence('vehicle', 'Sam', '', 'North trailhead')).toBe(
      'Another group saw the vehicle at North trailhead',
    );
  });

  it('enforces all 7 anti-stalking and Dec 23 safeguards in checkNearbyEligibility', () => {
    expect(checkNearbyEligibility(okFacts())).toEqual({ ok: true });
    expect(ASK_COOLDOWN_MS).toBe(DAY_MS);

    expect(checkNearbyEligibility(okFacts({ enabled: false }))).toMatchObject({ ok: false, code: 'DISABLED' });
    expect(checkNearbyEligibility(okFacts({ isTold: false }))).toMatchObject({ ok: false, code: 'NOT_OVERDUE' });
    expect(checkNearbyEligibility(okFacts({ optedIn: false }))).toMatchObject({ ok: false, code: 'NOT_OPTED_IN' });
    expect(checkNearbyEligibility(okFacts({ goingMembersCount: 1 }))).toMatchObject({ ok: false, code: 'SOLO_TRIP' });
    expect(checkNearbyEligibility(okFacts({ accountAgeMs: 6 * DAY_MS }))).toMatchObject({
      ok: false,
      code: 'ACCOUNT_TOO_NEW',
    });
    expect(checkNearbyEligibility(okFacts({ hasOwnPhonePlaceInArea: false }))).toMatchObject({
      ok: false,
      code: 'NO_PHONE_PLACE',
    });
    expect(checkNearbyEligibility(okFacts({ askedWithin24h: true }))).toMatchObject({
      ok: false,
      code: 'ALREADY_ASKED',
    });
    // However long ago: one ask for each time someone is overdue.
    expect(checkNearbyEligibility(okFacts({ askedForThisOverdue: true }))).toMatchObject({
      ok: false,
      code: 'ALREADY_ASKED',
    });
  });
});
