import { describe, expect, it } from 'vitest';
import { huntInviteEmail } from '../../../src/infra/mail/templates.js';

const notice = { sender: 'Ann', hunt: 'Deer · Archery at Allatoona WMA', note: '' };
const text = (days: { from: string; to: string }[] | null) =>
  huntInviteEmail('bob@example.org', 'https://example.org/friends', { ...notice, days }).text;

describe('huntInviteEmail', () => {
  it('names the days invited to: the whole hunt, one day, one range or several', () => {
    expect(text(null)).toContain('invited you for the whole hunt.');
    expect(text([{ from: '2026-10-03', to: '2026-10-03' }])).toContain('invited you on Oct 3, 2026.');
    expect(text([{ from: '2026-10-03', to: '2026-10-06' }])).toContain('from Oct 3, 2026 to Oct 6, 2026.');
    expect(
      text([
        { from: '2026-09-12', to: '2026-09-16' },
        { from: '2026-09-19', to: '2026-09-19' },
        { from: '2026-09-30', to: '2026-10-02' },
      ]),
    ).toContain('invited you on Sep 12–16, Sep 19 and Sep 30 – Oct 2, 2026.');
  });
});
