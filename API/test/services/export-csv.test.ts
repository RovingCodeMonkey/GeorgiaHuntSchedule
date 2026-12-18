import { describe, expect, it } from 'vitest';
import type { HuntRecord } from '../../src/domain/hunt.js';
import { csvSafe, toCsv } from '../../src/services/export.js';

const record: HuntRecord = {
  location_type: 'WMA',
  location_name: '=HYPERLINK("https://example.com","Click")',
  counties: ['Bibb'],
  animal: 'Deer',
  weapon_type: 'Archery',
  start_date: '2026-09-12',
  end_date: '2026-10-16',
  specifications: ['Quota'],
  bag_limit_notes: '@SUM(1+1)',
  source_page: 3,
  source_text: 'Sept. 12-Oct. 16',
};

describe('CSV export', () => {
  it('neutralises text a spreadsheet would run as a formula', () => {
    for (const risky of ['=1+1', '+1', '-1', '@A1', '\t=1', '\r=1']) expect(csvSafe(risky)).toBe(`'${risky}`);
    for (const hidden of [' =1+1', '  @A1', '\n=1', '\u0000+1', ' \u001f-1']) {
      expect(csvSafe(hidden)).toBe(`'${hidden}`);
    }
    for (const plain of ['Deer', '2026-09-12', '', 'a=b', ' Deer', ' 1-2']) expect(csvSafe(plain)).toBe(plain);
    expect(csvSafe(-3)).toBe(-3);
    expect(csvSafe(null)).toBeNull();
  });

  it('applies to staff-editable fields in the file', async () => {
    const text = (await toCsv([record])).toString('utf8');
    expect(text).toContain(`"'=HYPERLINK(""https://example.com"",""Click"")"`);
    expect(text).toContain("'@SUM(1+1)");
    expect(text).not.toMatch(/(^|,)=HYPERLINK/m);
  });
});
