import { describe, expect, it } from 'vitest';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import { quotaApplication } from '../../src/domain/quota-deadlines.js';

const { deadlines } = georgiaProfile.quotaDeadlines;
const on = (animal: string, today: string, tags: string[] = ['Quota']) =>
  quotaApplication(deadlines, { animal, tags }, 2026, today);

describe('quota applications', () => {
  it('open and close on their days, the last one included', () => {
    expect(on('Deer', '2026-05-31')).toMatchObject({
      status: 'not_open',
      text: 'Applications open June 1, until September 1',
    });
    expect(on('Deer', '2026-06-01')).toMatchObject({ status: 'open', text: 'Apply by September 1' });
    expect(on('Deer', '2026-09-01').status).toBe('open');
    expect(on('Deer', '2026-09-02')).toMatchObject({
      status: 'closed',
      closes: '2026-09-01',
      text: 'Applications closed September 1',
    });
  });

  it('close in the season’s second year for turkey', () => {
    expect(on('Turkey', '2026-12-24')).toMatchObject({ opens: '2026-06-01', closes: '2027-02-15', status: 'open' });
    expect(on('Turkey', '2027-02-16').status).toBe('closed');
  });

  it('have dates of their own for dog hunts, and none for a kind DNR’s page leaves out', () => {
    expect(on('Deer', '2026-09-15', ['Quota', 'Dog Hunting'])).toMatchObject({ closes: '2026-09-30', status: 'open' });
    expect(on('Bear', '2026-08-01', ['Dog Hunting', 'Quota']).closes).toBe('2026-08-15');
    expect(on('Bear', '2026-08-01')).toMatchObject({ status: 'unknown', closes: null });
  });
});
