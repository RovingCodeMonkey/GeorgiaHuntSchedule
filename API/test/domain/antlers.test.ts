import { describe, expect, it } from 'vitest';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import {
  antlerFactor,
  bestAntlers,
  clashOutcome,
  estimateEighths,
  openClashes,
  parentLandName,
  parseMethod,
  parseScore,
  scoreInches,
  scoreText,
  type AntlerClash,
  type ListedAntlers,
  type StaffAntlers,
} from '../../src/domain/antlers.js';

const rule = georgiaProfile.trophy;
const at = (inches: number, eighths = 0): number => inches * 8 + eighths;

describe('antler scores as text', () => {
  it('reads the ways the lists write a score', () => {
    expect(parseScore('215 7/8*')).toEqual({ eighths: at(215, 7), estimate: false, nonTypical: true, below: false });
    expect(parseScore('160 5/8')).toMatchObject({ eighths: at(160, 5), nonTypical: false });
    expect(parseScore('~158"')).toEqual({ eighths: at(158), estimate: true, nonTypical: false, below: false });
    expect(parseScore('<100"')).toEqual({ eighths: at(100), estimate: true, nonTypical: false, below: true });
    expect(parseScore('~140 0/8')).toMatchObject({ eighths: at(140), estimate: true });
    expect(parseScore('150-5/8')).toMatchObject({ eighths: at(150, 5) });
    expect(parseScore('150-1/4')).toMatchObject({ eighths: at(150, 2) });
    expect(parseScore('126/1/8')).toMatchObject({ eighths: at(126, 1) });
    expect(parseScore('162″')).toMatchObject({ eighths: at(162) });
    for (const bad of ['', 'N/A', '150 1/3', '150 9/8', 'about 150']) expect(parseScore(bad)).toBeNull();
  });

  it('writes eighths back, rounding inches down', () => {
    expect(scoreText(1300)).toBe('162 4/8');
    expect(scoreText(at(140))).toBe('140 0/8');
    expect(scoreInches(at(162, 7))).toBe(162);
  });

  it('reads both sources’ methods', () => {
    expect(parseMethod('Firearm (Default)')).toBe('Firearms');
    expect(parseMethod('Bow (b)')).toBe('Archery');
    expect(parseMethod('Muzzleloader (m)')).toBe('Muzzleloader');
    expect(parseMethod('Crossbow (c)')).toBe('Crossbow');
    expect(parseMethod('Pick-up (p)')).toBe('Found');
    expect(parseMethod('Blackpowde')).toBe('Muzzleloader');
    expect(parseMethod('Archery')).toBe('Archery');
    expect(parseMethod('Illegal')).toBe('Other');
    expect(parseMethod('N/A (Unscored)')).toBeNull();
    expect(parseMethod('')).toBeNull();
  });

  it('finds a tract’s parent area', () => {
    expect(parentLandName('Rich Mountain WMA— Cartecay Tract')).toBe('Rich Mountain WMA');
    expect(parentLandName('Chattahoochee Fall Line WMA—Almo')).toBe('Chattahoochee Fall Line WMA');
    expect(parentLandName('Clarks Hill WMA – East')).toBe('Clarks Hill WMA');
    expect(parentLandName('Cedar Creek WMA')).toBeNull();
  });
});

const listed = (inches: number, kind: ListedAntlers['kind'] = 'scored', nonTypical = false): ListedAntlers => ({
  kind,
  score_eighths: at(inches),
  non_typical: nonTypical,
  method: 'Firearms',
});
const staff = (inches: number, base: ListedAntlers | null, kind: StaffAntlers['kind'] = 'scored'): StaffAntlers => ({
  kind,
  score_eighths: at(inches),
  non_typical: false,
  method: 'Archery',
  reason: 'Checked the photo',
  base,
});

describe('which score a land gets', () => {
  const parent = { score_eighths: at(170), non_typical: false, method: null, kind: 'scored', source: 'list' } as const;

  it('takes staff’s, then a scored buck, then the parent’s, then a listed estimate, then the calculated one', () => {
    const all = { staff: staff(150, null), listed: listed(160), parent, calculatedEighths: at(120) };
    expect(bestAntlers(all)).toMatchObject({ score_eighths: at(150), kind: 'scored', source: 'staff' });
    expect(bestAntlers({ ...all, staff: null })).toMatchObject({ score_eighths: at(160), source: 'list' });
    expect(bestAntlers({ ...all, staff: null, listed: listed(140, 'estimate') })).toMatchObject({
      score_eighths: at(170),
      kind: 'parent',
    });
    expect(bestAntlers({ ...all, staff: null, listed: listed(140, 'estimate'), parent: null })).toMatchObject({
      score_eighths: at(140),
      kind: 'estimate',
      source: 'list',
    });
    expect(bestAntlers({ staff: null, listed: null, parent: null, calculatedEighths: at(120) })).toMatchObject({
      kind: 'estimate',
      source: 'calculated',
    });
    expect(bestAntlers({ staff: null, listed: null, parent: null, calculatedEighths: null })).toBeNull();
  });

  it('keeps staff’s kind: an estimate staff set stays an estimate', () => {
    expect(
      bestAntlers({ staff: staff(130, null, 'estimate'), listed: null, parent: null, calculatedEighths: null }),
    ).toMatchObject({ kind: 'estimate', source: 'staff' });
  });
});

describe('the calculated estimate', () => {
  const est = rule.estimate;

  it('rounds to whole inches within its limits, averaging the counties’ logs', () => {
    // 103 + 10 ln(1 + 2) + 3.7 ln(1 + 45) = 103 + 10.99 + 14.17 = 128.2
    expect(estimateEighths([2], null, est)).toBe(at(128));
    expect(estimateEighths([2], 45, est)).toBe(at(128));
    // Two counties: the mean of ln(1 + 0) and ln(1 + 8) = 1.10 → 103 + 11.0 + 14.2
    expect(estimateEighths([0, 8], 45, est)).toBe(at(128));
    expect(estimateEighths([0], 0, est)).toBe(at(103));
    expect(estimateEighths([1000], 100_000, est)).toBe(at(150));
    expect(estimateEighths([0], 0, { ...est, base: 50 })).toBe(at(100));
  });

  it('gives nothing for a land without a county', () => {
    expect(estimateEighths([], 45, est)).toBeNull();
  });
});

describe('the antler factor', () => {
  it('doubles every 40″ from 135″, within 1/3 to 4', () => {
    expect(antlerFactor({ score_eighths: at(135), kind: 'scored' }, false, rule)).toBe(1);
    expect(antlerFactor({ score_eighths: at(175), kind: 'scored' }, false, rule)).toBeCloseTo(2);
    expect(antlerFactor({ score_eighths: at(115), kind: 'scored' }, false, rule)).toBeCloseTo(0.707, 3);
    expect(antlerFactor({ score_eighths: at(260), kind: 'scored' }, false, rule)).toBe(4);
    expect(antlerFactor({ score_eighths: at(60), kind: 'scored' }, false, rule)).toBeCloseTo(1 / 3);
  });

  it('counts an estimate half as far from the middle, nothing as 0.7, Antlerless Only as 0', () => {
    expect(antlerFactor({ score_eighths: at(175), kind: 'estimate' }, false, rule)).toBeCloseTo(Math.SQRT2);
    expect(antlerFactor({ score_eighths: at(175), kind: 'parent' }, false, rule)).toBeCloseTo(Math.SQRT2);
    expect(antlerFactor(null, false, rule)).toBe(0.7);
    expect(antlerFactor({ score_eighths: at(200), kind: 'scored' }, true, rule)).toBe(0);
  });
});

describe('clashes between a new list and staff’s score', () => {
  it('keeps staff’s when the list says what it said when they set theirs', () => {
    expect(clashOutcome(staff(150, listed(140)), listed(140))).toBe('keep');
  });

  it('drops staff’s when the list now agrees with it', () => {
    expect(clashOutcome(staff(150, listed(140)), listed(150))).toBe('drop');
    expect(clashOutcome(staff(150, null), listed(150))).toBe('drop');
  });

  it('asks when the list says something else', () => {
    expect(clashOutcome(staff(150, listed(140)), listed(145))).toBe('clash');
    expect(clashOutcome(staff(150, listed(140)), listed(140, 'scored', true))).toBe('clash');
    expect(clashOutcome(staff(150, null), listed(145))).toBe('clash');
  });

  it('asks when the list no longer lists a scored buck there, unless it never did', () => {
    expect(clashOutcome(staff(150, listed(140)), null)).toBe('clash');
    expect(clashOutcome(staff(150, null), null)).toBe('keep');
    expect(clashOutcome(staff(150, listed(140, 'estimate')), null)).toBe('keep');
  });

  it('never asks about an estimate', () => {
    expect(clashOutcome(staff(150, listed(140)), listed(120, 'estimate'))).toBe('keep');
    expect(clashOutcome(staff(150, listed(130, 'estimate'), 'estimate'), listed(125, 'estimate'))).toBe('keep');
  });

  it('treats an answer given for an older staff score as no answer', () => {
    const clash: AntlerClash = {
      landId: 7,
      landName: 'Cedar Creek WMA',
      staff: { ...staff(150, listed(140)), updatedAt: '2026-12-20T00:00:00Z', updatedBy: 'a@example.org' },
      listed: listed(145),
    };
    const answer = { choice: 'staff', answered_by: 'b@example.org' } as const;
    expect(openClashes([clash], {})).toEqual([clash]);
    expect(openClashes([clash], { '7': { ...answer, staff_updated_at: '2026-12-20T00:00:00Z' } })).toEqual([]);
    expect(openClashes([clash], { '7': { ...answer, staff_updated_at: '2026-12-19T00:00:00Z' } })).toEqual([clash]);
  });
});
