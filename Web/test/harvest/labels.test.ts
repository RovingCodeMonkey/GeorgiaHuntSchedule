import { describe, expect, it } from 'vitest';
import {
  bucksDoesLabel,
  changeColor,
  changeLabel,
  gameNoun,
  harvestDates,
  huntLabel,
  percentLabel,
  pointsLabel,
} from '../../src/harvest/labels';
import { countiesLabel, huntTitle, weekdayLabel } from '../../src/search/format';

describe('harvest labels', () => {
  it('formats success as whole percentages', () => {
    expect(percentLabel(0.184)).toBe('18%');
    expect(percentLabel(0)).toBe('0%');
    expect(percentLabel(0.004)).toBe('<1%');
    expect(percentLabel(1.25)).toBe('125%');
    expect(percentLabel(null)).toBeNull();
  });

  it('names the hunt by weapon and tags, omitting Not Specified weapons', () => {
    expect(huntLabel({ weaponType: 'Archery', tags: [] })).toBe('Archery');
    expect(huntLabel({ weaponType: 'Archery', tags: ['Youth', 'Bonus'] })).toBe('Archery · Youth · Bonus');
    expect(huntLabel({ weaponType: 'Not Specified', tags: ['Youth', 'Bonus'] })).toBe('Youth · Bonus');
    expect(huntLabel({ weaponType: 'Not Specified', tags: [] })).toBe('');
  });

  it('gives dates, or the whole season when DNR reports it as one', () => {
    expect(harvestDates({ startDate: '2025-10-01', endDate: '2025-10-05' })).toBe('Oct 1 – Oct 5, 2025');
    expect(harvestDates({ startDate: null, endDate: null })).toBe('Whole season');
  });

  it('counts game: deer stay deer, bears take a plural', () => {
    expect(gameNoun('Deer', 1)).toBe('deer');
    expect(gameNoun('Deer', 40)).toBe('deer');
    expect(gameNoun('Bear', 1)).toBe('bear');
    expect(gameNoun('Bear', 0)).toBe('bears');
    expect(gameNoun('Turkey', 3)).toBe('turkey');
  });

  it('splits bucks and does only when both are known', () => {
    expect(bucksDoesLabel(58, 1200)).toBe('58 bucks · 1,200 does');
    expect(bucksDoesLabel(1, 1)).toBe('1 buck · 1 doe');
    expect(bucksDoesLabel(58, null)).toBeNull();
    expect(bucksDoesLabel(null, null)).toBeNull();
  });

  it('shows relative change with an arrow', () => {
    expect(changeLabel(0.124)).toBe('▲ 12%');
    expect(changeLabel(-0.04)).toBe('▼ 4%');
    expect(changeLabel(0.001)).toBe('No change');
    expect(changeLabel(null)).toBeNull();
  });

  it('shows a change in success in percentage points', () => {
    expect(pointsLabel(0.2, 0.18)).toBe('▲ 2 pts');
    expect(pointsLabel(0.17, 0.18)).toBe('▼ 1 pt');
    expect(pointsLabel(0.18, 0.18)).toBe('No change');
    expect(pointsLabel(null, 0.18)).toBeNull();
  });

  it('colours up green and down red', () => {
    expect(changeColor('▲ 2 pts')).toBe('teal');
    expect(changeColor('▼ 4%')).toBe('red');
    expect(changeColor('No change')).toBe('dimmed');
    expect(changeColor(null)).toBe('dimmed');
  });
});

describe('shared wording', () => {
  it('names a hunt by animal and weapon', () => {
    expect(huntTitle({ animal: 'Deer', weapon_type: 'Archery' })).toBe('Deer · Archery');
  });

  it('writes a nearby day without its year', () => {
    expect(weekdayLabel('2026-12-04')).toBe('Fri Dec 4');
  });

  it('lists counties as a phrase', () => {
    expect(countiesLabel([])).toBeNull();
    expect(countiesLabel(['Jasper'])).toBe('Jasper County');
    expect(countiesLabel(['Jasper', 'Jones'])).toBe('Jasper and Jones counties');
    expect(countiesLabel(['Jasper', 'Jones', 'Putnam'])).toBe('Jasper, Jones and Putnam counties');
  });
});
