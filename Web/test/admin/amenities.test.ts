import { describe, expect, it } from 'vitest';
import { amenitiesBody, amenitiesLabel, amenitiesValues, setByLabel } from '../../src/admin/amenities';

const dnr = {
  camping: true,
  ada: false,
  boat_ramp: true,
  dnr_url: 'https://georgiawildlife.com/a',
  lodging_url: null,
  source_names: ['A WMA'],
};

describe('amenities wording', () => {
  it('starts the form from staff’s values, else DNR’s, else nothing', () => {
    const staff = { camping: false, ada: true, boat_ramp: false, dnr_url: null, lodging_url: null };
    expect(amenitiesValues(staff, dnr)).toEqual({
      camping: false,
      ada: true,
      boat_ramp: false,
      dnr_url: '',
      lodging_url: '',
    });
    expect(amenitiesValues(null, dnr)).toMatchObject({ camping: true, dnr_url: 'https://georgiawildlife.com/a' });
    expect(amenitiesValues(null, null)).toEqual({
      camping: false,
      ada: false,
      boat_ramp: false,
      dnr_url: '',
      lodging_url: '',
    });
  });

  it('sends blank links as none', () => {
    expect(
      amenitiesBody({ camping: true, ada: false, boat_ramp: false, dnr_url: ' https://x.org/a ', lodging_url: ' ' }),
    ).toEqual({ camping: true, ada: false, boat_ramp: false, dnr_url: 'https://x.org/a', lodging_url: null });
  });

  it('names the flags and who set them', () => {
    expect(amenitiesLabel(dnr)).toBe('Camping, Boat ramp');
    expect(amenitiesLabel({ camping: false, ada: false, boat_ramp: false })).toBe('None');
    expect(setByLabel({ updated_at: '2026-12-06T03:00:00.000Z', updated_by: 'a@b.org' })).toBe(
      'Set by a@b.org on Dec 5, 2026',
    );
    expect(setByLabel({ updated_at: '2026-12-05T15:00:00.000Z', updated_by: null })).toBe(
      'Set by staff on Dec 5, 2026',
    );
  });
});
