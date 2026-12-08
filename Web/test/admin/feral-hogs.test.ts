import { describe, expect, it } from 'vitest';
import type { FeralHogSectionDto, FeralHogsDto } from '../../src/admin/api';
import {
  choiceOf,
  evidenceLine,
  hogChangeSummary,
  hogMarksBody,
  hogStatusLabel,
  sectionLabel,
  type HogChoice,
} from '../../src/admin/feral-hogs';

function section(over: Partial<FeralHogSectionDto> = {}): FeralHogSectionDto {
  return {
    location_name: '',
    mark: null,
    status: 'unknown',
    source: 'none',
    hog_hunts: 0,
    user_marks: 0,
    hog_hunts_if_yes: 0,
    ...over,
  };
}

const staffMark = (status: 'yes' | 'no', note: string | null = null): FeralHogSectionDto['mark'] => ({
  status,
  note,
  updated_at: '2026-12-08T12:00:00Z',
  updated_by: 'Staff',
});

function data(sections: FeralHogSectionDto[], evidence: FeralHogsDto['evidence'] = []): FeralHogsDto {
  return { version: 3, sections, evidence };
}

const choices = (entries: [string, HogChoice][]): Map<string, HogChoice> => new Map(entries);

describe('feral hog marks', () => {
  it('reads the choice and the status in words', () => {
    expect(choiceOf(section())).toBe('evidence');
    expect(choiceOf(section({ mark: staffMark('no') }))).toBe('no');
    expect(hogStatusLabel(section())).toBe('Unknown: no hog hunts');
    expect(hogStatusLabel(section({ status: 'yes', source: 'staff' }))).toBe('Has hogs (staff)');
    expect(hogStatusLabel(section({ status: 'yes', source: 'evidence' }))).toBe('Has hogs (from the booklet)');
    expect(sectionLabel(section())).toBe('Whole land');
    expect(sectionLabel(section({ location_name: 'Oaky Woods WMA (Youth Area)' }))).toBe('Oaky Woods WMA (Youth Area)');
  });

  it('cites the booklet', () => {
    expect(
      evidenceLine({
        season_start_year: 2026,
        location_name: 'Oaky Woods WMA',
        kind: 'text',
        text: 'Feral hogs may be taken during any open season.',
        page: 112,
      }),
    ).toBe('2026 booklet p. 112, Oaky Woods WMA: Feral hogs may be taken during any open season.');
    expect(
      evidenceLine({
        season_start_year: 2025,
        location_name: 'Ossabaw Island WMA',
        kind: 'hunt',
        text: 'Feral Hog · Firearms',
        page: 98,
      }),
    ).toBe('2025 booklet p. 98, Ossabaw Island WMA: prints a feral hog hunt: Feral Hog · Firearms');
  });

  it('sends only the marks that changed', () => {
    const d = data([section(), section({ location_name: 'A (South)', mark: staffMark('no', 'Fenced') })]);
    expect(hogMarksBody(d, new Map())).toEqual([]);
    expect(hogMarksBody(d, choices([['', 'yes']]), new Map([['', ' Owner list ']]))).toEqual([
      { location_name: '', status: 'yes', note: 'Owner list' },
    ]);
    // Back to the evidence clears the mark and its note.
    expect(hogMarksBody(d, choices([['A (South)', 'evidence']]))).toEqual([
      { location_name: 'A (South)', status: null, note: null },
    ]);
    // A changed note alone is sent too.
    expect(hogMarksBody(d, new Map(), new Map([['A (South)', 'Fenced off']]))).toEqual([
      { location_name: 'A (South)', status: 'no', note: 'Fenced off' },
    ]);
  });

  it('says what saving adds and removes', () => {
    const land = section({ hog_hunts_if_yes: 9 });
    expect(hogChangeSummary(data([land]), choices([['', 'yes']]))).toEqual({
      text: 'Adds 9 hog hunts in the latest season',
      confirm: false,
    });
    const withHogs = section({ status: 'yes', source: 'staff', mark: staffMark('yes'), hog_hunts: 20, user_marks: 2 });
    expect(hogChangeSummary(data([withHogs]), choices([['', 'no']]))).toEqual({
      text: 'Removes 20 hog hunts; 2 marks on them go too',
      confirm: true,
    });
    expect(hogChangeSummary(data([withHogs]), new Map())).toEqual({ text: null, confirm: false });
  });

  it('counts sections under the whole land', () => {
    const land = section({ status: 'yes', source: 'evidence' });
    const north = section({
      location_name: 'B (North)',
      status: 'yes',
      source: 'evidence',
      hog_hunts: 6,
      user_marks: 1,
    });
    const south = section({ location_name: 'B (South)', status: 'yes', source: 'evidence', hog_hunts: 4 });
    const evidence: FeralHogsDto['evidence'] = [
      { season_start_year: 2026, location_name: 'B (North)', kind: 'text', text: 'Feral hogs may be taken.', page: 7 },
    ];
    // One section marked "No hogs": only its rows go.
    expect(hogChangeSummary(data([land, north, south], evidence), choices([['B (North)', 'no']]))).toEqual({
      text: 'Removes 6 hog hunts; 1 mark on them goes too',
      confirm: true,
    });
    // The whole land "No hogs": every section without its own mark follows.
    expect(hogChangeSummary(data([land, north, south], evidence), choices([['', 'no']])).text).toBe(
      'Removes 10 hog hunts; 1 mark on them goes too',
    );
  });
});
