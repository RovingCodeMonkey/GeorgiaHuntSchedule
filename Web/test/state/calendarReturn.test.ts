import { describe, expect, it } from 'vitest';
import { returnLabel } from '../../src/state/calendarReturn';

describe('returnLabel', () => {
  it('names the week, or My hunts and its week or month', () => {
    expect(returnLabel({ on: '2026-09-10' }, '2026-12-09')).toBe('Back to calendar · Sep 7 – 13, 2026');
    expect(returnLabel({}, '2026-12-09')).toBe('Back to calendar · Dec 7 – 13, 2026');
    expect(returnLabel({ cal: 'mine', on: '2026-09-10' }, '2026-12-09')).toBe('Back to My hunts · Sep 7 – 13, 2026');
    expect(returnLabel({ cal: 'mine', period: 'month', on: '2026-09-10' }, '2026-12-09')).toBe(
      'Back to My hunts · September 2026',
    );
  });
});
