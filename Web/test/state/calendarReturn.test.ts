import { describe, expect, it } from 'vitest';
import { returnLabel } from '../../src/state/calendarReturn';

describe('returnLabel', () => {
  it('names All hunts by its week, the saved one or this one', () => {
    expect(returnLabel({ on: '2026-09-10' }, '2026-12-09')).toBe('Back to calendar · Sep 7 – 13, 2026');
    expect(returnLabel({}, '2026-12-09')).toBe('Back to calendar · Dec 7 – 13, 2026');
    expect(returnLabel({ period: 'month', on: '2026-09-10' }, '2026-12-09')).toBe('Back to calendar · September 2026');
  });

  it('names My hunts by its month, the zoom it opens on, or by its week', () => {
    expect(returnLabel({ cal: 'mine', on: '2026-09-10' }, '2026-12-09')).toBe('Back to My hunts · September 2026');
    expect(returnLabel({ cal: 'mine', period: 'week', on: '2026-09-10' }, '2026-12-09')).toBe(
      'Back to My hunts · Sep 7 – 13, 2026',
    );
  });

  it('names Availability by its month, or by its week', () => {
    expect(returnLabel({ cal: 'availability' }, '2026-12-22')).toBe('Back to Availability · December 2026');
    expect(returnLabel({ cal: 'availability', period: 'week', on: '2026-12-24' }, '2026-12-22')).toBe(
      'Back to Availability · Dec 21 – 27, 2026',
    );
  });
});
