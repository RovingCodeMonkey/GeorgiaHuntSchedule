import { ANTLERS_FORMAT, type AntlersSeed } from '@ga-hunts/api/antlers';
import { describe, expect, it } from 'vitest';
import {
  antlerDraft,
  antlerList,
  antlersBody,
  antlersFormSchema,
  antlersValues,
  draftChanges,
  effectLabel,
  isAntlerList,
  ordinal,
  scoreProblem,
  valueLabel,
  withChange,
  withoutRow,
  withRow,
} from '../../src/admin/antlers';
import { isRutMap } from '../../src/admin/rut';
import { landAntlers } from '../msw/admin';

const LIST: AntlersSeed = {
  format: ANTLERS_FORMAT,
  source: { name: 'Georgia Outdoor News', url: null },
  areas: [
    {
      name: 'B.F. Grant',
      lands: ['B. F. Grant WMA'],
      score_eighths: 1727,
      non_typical: true,
      method: 'Firearms',
      estimate: false,
    },
    { name: 'Chattahoochee NF', score_eighths: 1120, non_typical: false, method: null, estimate: true },
  ],
  counties: [{ county: 'Jasper', score_eighths: 1504, non_typical: false, method: null }],
};

describe('the trophy list form', () => {
  it('writes back exactly the list it started from', () => {
    const draft = antlerDraft(LIST);
    expect(draft.areas.map((a) => a.score)).toEqual(['215 7/8*', '~140']);
    expect(antlerList(draft)).toEqual(LIST);
    expect(draftChanges(draft, draft)).toBeNull();
  });

  it('tells a trophy list from a rut map', () => {
    expect(isAntlerList(LIST)).toBe(true);
    expect(isRutMap(LIST)).toBe(false);
  });

  it('adds, changes and removes rows, and counts them', () => {
    const start = antlerDraft(LIST);
    let draft = withRow(start, 'areas', ' cedar creek wma ', ['Cedar Creek WMA'], start);
    expect(draft.areas[0]).toEqual({
      id: 2,
      name: 'Cedar Creek WMA',
      lands: ['Cedar Creek WMA'],
      score: '',
      method: null,
    });
    expect(antlerList(draft)).toBeNull(); // no score yet
    expect(withRow(draft, 'areas', 'CEDAR CREEK WMA', [], start)).toBe(draft); // already there
    draft = withChange(draft, 'areas', 2, { score: '150 1/2', method: 'Archery' });
    draft = withoutRow(draft, 'areas', 0);
    draft = withChange(draft, 'counties', 0, { score: '199 5/8' });
    expect(draftChanges(start, draft)).toBe('Changed: 2 areas, 1 county');
    expect(antlerList(draft)?.areas[0]).toMatchObject({ score_eighths: 1204, method: 'Archery', estimate: false });
  });

  it('gives a removed row back its lands, and keeps two rows of one name apart', () => {
    const start = antlerDraft({ ...LIST, areas: LIST.areas.flatMap((a) => [a, { ...a, lands: ['Other WMA'] }]) });
    const removed = withoutRow(start, 'areas', 1);
    expect(removed.areas.map((r) => r.id)).toEqual([0, 2, 3]);
    const first = antlerDraft(LIST);
    const again = withRow(withoutRow(first, 'areas', 0), 'areas', 'b.f. grant', [], first);
    expect(again.areas[0]).toEqual(first.areas[0]);
    expect(draftChanges(first, again)).toBeNull();
  });

  it('says what is wrong with a score', () => {
    expect(scoreProblem({ score: '162 4/8' }, 'areas')).toBeNull();
    expect(scoreProblem({ score: 'big' }, 'areas')).toMatch(/162 4\/8/);
    expect(scoreProblem({ score: '~140' }, 'areas')).toBeNull();
    expect(scoreProblem({ score: '~140' }, 'counties')).toMatch(/estimate/);
  });
});

describe('a land’s score', () => {
  it('words scores', () => {
    expect(valueLabel({ kind: 'scored', score_eighths: 1026, non_typical: false, method: 'Archery' })).toBe(
      '128 2/8″, scored, archery',
    );
    expect(valueLabel({ kind: 'estimate', score_eighths: 960, non_typical: false, method: null })).toBe(
      '~120″, estimate',
    );
    expect([1, 2, 3, 4, 11, 12, 13, 21, 103, 111].map(ordinal)).toEqual(
      ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '103rd', '111th'], // prettier-ignore
    );
  });

  it('says where a new score would rank', () => {
    const data = landAntlers(); // 118″ among 162½, 150, 135 and 112½
    expect(effectLabel(data, 1240)).toBe('Effect: from 4th to 2nd of the 5 areas with a score.');
    expect(effectLabel(data, 950)).toBe('Effect: stays 4th of the 5 areas with a score.');
    expect(effectLabel({ ...data, effective: null }, 2000)).toBe('Effect: 1st of the 5 areas with a score.');
    expect(effectLabel(data, null)).toBeNull();
  });

  it('starts the form from the score in effect and checks it', () => {
    const data = landAntlers();
    const values = antlersValues(data);
    expect(values).toMatchObject({ inches: 118, eighths: '0', kind: 'estimate', reason: '' });
    const schema = antlersFormSchema(data.limits);
    expect(schema.safeParse(values).success).toBe(false); // no reason
    const good = { ...values, inches: 134, eighths: '4', reason: ' Two checked in ' };
    expect(schema.safeParse(good).success).toBe(true);
    expect(schema.safeParse({ ...good, inches: 1345 }).success).toBe(false);
    expect(schema.safeParse({ ...good, inches: '' }).success).toBe(false);
    expect(antlersBody(good)).toEqual({
      kind: 'estimate',
      score_eighths: 1076,
      non_typical: false,
      method: null,
      reason: 'Two checked in',
    });
  });
});
