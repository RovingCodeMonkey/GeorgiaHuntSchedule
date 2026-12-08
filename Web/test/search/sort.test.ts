import { describe, expect, it } from 'vitest';
import { effectiveSort, toApiBody } from '../../src/search/request';
import { defaultSort, recommendAvailable, recommendHelp, type RecommendOptions } from '../../src/search/sort';

const RECOMMEND: RecommendOptions = {
  animals: ['Deer', 'Bear', 'Turkey'],
  groups: [
    { key: 'big-game', label: 'Big game', animals: ['Deer', 'Bear', 'Turkey'] },
    { key: 'small-game', label: 'Small game', animals: ['Rabbit', 'Squirrel'] },
  ],
};

const RECOMMENDED = [
  { key: 'recommended', descending: true },
  { key: 'start_date', descending: false },
];
const NEAREST = defaultSort(true);
const SOONEST = defaultSort(false);

describe('recommendAvailable', () => {
  it('applies when every animal searched is one it rates', () => {
    expect(recommendAvailable({ animal: ['Deer'] }, RECOMMEND)).toBe(true);
    expect(recommendAvailable({ animal: ['bear'] }, RECOMMEND)).toBe(true);
    expect(recommendAvailable({ animal: ['Deer', 'Bear'] }, RECOMMEND)).toBe(true);
    expect(recommendAvailable({ animal_group: ['big-game'] }, RECOMMEND)).toBe(true);
  });

  it('does not apply to all animals, other animals, other groups or the statewide side', () => {
    expect(recommendAvailable({}, RECOMMEND)).toBe(false);
    expect(recommendAvailable({ animal: ['Rabbit'] }, RECOMMEND)).toBe(false);
    expect(recommendAvailable({ animal: ['Deer', 'Rabbit'] }, RECOMMEND)).toBe(false);
    expect(recommendAvailable({ animal_group: ['small-game'] }, RECOMMEND)).toBe(false);
    expect(recommendAvailable({ animal: ['Deer'], scope: 'statewide' }, RECOMMEND)).toBe(false);
    // Options still loading.
    expect(recommendAvailable({ animal: ['Deer'] }, undefined)).toBe(false);
  });
});

describe('defaultSort and effectiveSort', () => {
  it('defaults to Recommended whenever it applies, else Nearest or Soonest', () => {
    expect(defaultSort(true, true)).toEqual(RECOMMENDED);
    expect(defaultSort(false, true)).toEqual(RECOMMENDED);
    expect(effectiveSort({ animal: ['Turkey'] }, true, RECOMMEND)).toEqual(RECOMMENDED);
    expect(effectiveSort({ animal: ['Rabbit'] }, true, RECOMMEND)).toEqual(NEAREST);
    expect(effectiveSort({ animal: ['Rabbit'] }, false, RECOMMEND)).toEqual(SOONEST);
  });

  it('drops Recommended where it does not apply, keeping the rest of the sort', () => {
    expect(effectiveSort({ animal: ['Rabbit'], sort: ['-recommended', '-end_date'] }, false, RECOMMEND)).toEqual([
      { key: 'end_date', descending: true },
    ]);
    expect(effectiveSort({ animal: ['Rabbit'], sort: ['-recommended'] }, true, RECOMMEND)).toEqual(NEAREST);
    // A link's other sort is kept for Deer.
    expect(effectiveSort({ animal: ['Deer'], sort: ['-end_date'] }, true, RECOMMEND)).toEqual([
      { key: 'end_date', descending: true },
    ]);
  });

  it('sends -recommended in the request body', () => {
    const body = toApiBody(
      { animal: ['Deer'] },
      { season: 2026, location: null, today: '2026-12-01', isLatestSeason: false, recommend: RECOMMEND },
    );
    expect(body.sort).toEqual(['-recommended', 'start_date']);
  });
});

describe('recommendHelp', () => {
  it('names what it weighs, by animal', () => {
    expect(recommendHelp({ animal: ['Bear'] }, RECOMMEND)).toBe('Weighs distance, bears taken nearby and your marks');
    expect(recommendHelp({ animal: ['Turkey'] }, RECOMMEND)).toBe(
      'Weighs distance, gobblers taken nearby and your marks',
    );
    expect(recommendHelp({ animal: ['Deer'] }, RECOMMEND)).toBe(
      "Weighs distance, past success and the hunts you've marked",
    );
    expect(recommendHelp({ animal_group: ['big-game'] }, RECOMMEND)).toBe(
      "Weighs distance, past success and the hunts you've marked",
    );
  });
});
