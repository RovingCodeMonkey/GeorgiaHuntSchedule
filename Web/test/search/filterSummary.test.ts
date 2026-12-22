import { describe, expect, it } from 'vitest';
import {
  distanceSummary,
  listSummary,
  locationSummary,
  rutSummary,
  specialtySummary,
  specificsSummary,
} from '../../src/search/filterSummary';

describe('filter summaries', () => {
  it('names the rut stages picked, in their own order', () => {
    expect(rutSummary(undefined)).toEqual({ text: 'Any stage', tone: 'default' });
    expect(rutSummary(['post', 'peak'])).toEqual({ text: 'Peak breeding, Post-rut', tone: 'picked' });
  });

  it('says how far to look only once there is a location', () => {
    const at = (hasLocation: boolean, radiusMiles?: number, locationError = false) =>
      distanceSummary({ hasLocation, radiusMiles, locationError });
    expect(at(false)).toEqual({ text: 'Not set', tone: 'default' });
    expect(at(false, 50)).toEqual({ text: 'Not set', tone: 'default' });
    expect(at(true)).toEqual({ text: 'Any distance', tone: 'picked' });
    expect(at(true, 50)).toEqual({ text: 'Within 50 mi', tone: 'picked' });
    expect(at(false, undefined, true)).toEqual({ text: 'Location not found', tone: 'problem' });
    // A location set on the map after a failed attempt is what counts.
    expect(at(true, 25, true)).toEqual({ text: 'Within 25 mi', tone: 'picked' });
  });

  it('lists weapons and location types, or All', () => {
    expect(listSummary(undefined)).toEqual({ text: 'All', tone: 'default' });
    expect(listSummary([])).toEqual({ text: 'All', tone: 'default' });
    expect(listSummary(['Archery', 'Firearms'])).toEqual({ text: 'Archery, Firearms', tone: 'picked' });
    expect(listSummary(['WMA', 'State Park']).text).toBe('WMA, State Park');
  });

  it('names one location, counting the map picks, and counts more than one', () => {
    expect(locationSummary(undefined, [], undefined)).toEqual({ text: 'All', tone: 'default' });
    expect(locationSummary(['Ossabaw Island WMA'], [], undefined).text).toBe('Ossabaw Island WMA');
    expect(locationSummary(undefined, ['Allatoona WMA'], undefined).text).toBe('Allatoona WMA');
    expect(locationSummary(undefined, [], ['Troup']).text).toBe('Troup County');
    expect(locationSummary(['A WMA', 'B WMA'], ['C WMA'], undefined)).toEqual({ text: '3 picked', tone: 'picked' });
  });

  it('says specialty hunts are hidden, which are added, or which are the only ones', () => {
    expect(specialtySummary(undefined)).toEqual({ text: 'Hidden', tone: 'default' });
    expect(specialtySummary(['Quota', 'Hunt & Learn']).text).toBe('Also quota, hunt & learn');
    expect(specialtySummary(['Specialty']).text).toBe('Also other specialty');
    expect(specialtySummary(['Quota', 'Youth'], true)).toEqual({ text: 'Only quota, youth', tone: 'picked' });
    expect(specialtySummary([], true).text).toBe('Hidden');
  });

  it('lists hunt specifics and land flags together', () => {
    expect(specificsSummary(undefined, undefined)).toEqual({ text: 'Any', tone: 'default' });
    expect(specificsSummary(['Buck Only'], ['new']).text).toBe('Buck only, New area');
  });

  it('keeps a long list on one line: the whole text, cut by the line itself', () => {
    const many = ['Archery', 'Firearms', 'Muzzleloader', 'Primitive Weapons', 'Shotgun', 'Small Game Weapons'];
    expect(listSummary(many).text).toBe(many.join(', '));
  });
});
