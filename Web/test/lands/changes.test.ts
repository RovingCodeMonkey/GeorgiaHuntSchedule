import { describe, expect, it } from 'vitest';
import {
  acresChangeLabel,
  flagSeasons,
  landChangeBody,
  landChangeFormSchema,
  landChangeStatus,
  reviewRows,
} from '../../src/admin/land-changes';
import {
  expandedHarvestNote,
  landChangeChipLabel,
  landChangeChips,
  landChangeForSeason,
  landChangeSentence,
  landChangeTitle,
} from '../../src/lands/changes';
import { toApiBody, type RequestContext } from '../../src/search/request';
import { searchSchema } from '../../src/search/schema';
import { reconcileWithOptions } from '../../src/search/season';
import type { FilterOptions } from '../../src/api/client';
import { adminLandChange } from '../msw/landChanges';

const row = (kind: 'new' | 'expanded', season: number, before: number | null = null, after: number | null = null) => ({
  kind,
  season,
  acres_before: before,
  acres_after: after,
  note: null,
  source_url: null,
});

describe('land flags in words', () => {
  it('says what changed', () => {
    expect(landChangeSentence(row('new', 2026))).toBe('First open to hunting in 2026–27.');
    expect(landChangeSentence(row('expanded', 2026, 6818, 7589))).toBe(
      'About 770 acres added for 2026–27 (now 7,589).',
    );
    expect(landChangeSentence(row('expanded', 2025))).toBe('Grew for 2025–26.');
    expect(landChangeTitle(row('new', 2026))).toBe('New for 2026–27');
  });

  it('offers a chip per kind the year has, in order', () => {
    expect(landChangeChips(['expanded', 'new'])).toEqual([
      { kind: 'new', label: 'New area' },
      { kind: 'expanded', label: 'Expanded area' },
    ]);
    expect(landChangeChips([])).toEqual([]);
    expect(landChangeChipLabel('expanded')).toBe('Expanded area');
  });

  it('picks the area page’s flag for a hunt year: this year’s, else last year’s, New on a tie', () => {
    const changes = [row('expanded', 2025), row('new', 2026), row('expanded', 2026)];
    expect(landChangeForSeason(changes, 2026)?.kind).toBe('new');
    expect(landChangeForSeason(changes, 2027)?.season).toBe(2026);
    expect(landChangeForSeason(changes, 2028)).toBeNull();
    expect(landChangeForSeason(changes, 2024)).toBeNull();
    expect(expandedHarvestNote(changes)).toBe('Expanded in 2026–27: earlier seasons were on a smaller area.');
    expect(expandedHarvestNote([row('new', 2026)])).toBeNull();
  });
});

describe('the land_change search filter', () => {
  const ctx: RequestContext = { season: 2026, location: null, today: '2026-12-15', isLatestSeason: true };

  it('keeps known kinds from the URL, drops the rest, and sends them on the public side only', () => {
    const search = searchSchema.parse({ land_change: ['NEW', 'renamed', 'expanded'], when: 'any' });
    expect(search.land_change).toEqual(['new', 'expanded']);
    expect(toApiBody(search, ctx).land_change).toEqual(['new', 'expanded']);
    expect(toApiBody({ ...search, scope: 'statewide' }, ctx).land_change).toBeUndefined();
    expect(searchSchema.parse({ land_change: ['renamed'] }).land_change).toBeUndefined();
  });

  it('is dropped by the year reconcile when the year has no such flags', () => {
    const options = { landChanges: ['new'] } as unknown as FilterOptions;
    const base = {
      locationTypes: [],
      locationNames: [],
      animalGroups: [],
      animals: [],
      weaponTypes: [],
      specifications: [],
      publicLands: [],
    };
    const { search, removed } = reconcileWithOptions(
      { land_change: ['new', 'expanded'] },
      { ...base, ...options },
    );
    expect(search?.land_change).toEqual(['new']);
    expect(removed).toEqual(['expanded']);
  });
});

describe('the staff page', () => {
  it('words a flag’s status and acres', () => {
    expect(landChangeStatus(adminLandChange())).toBe('to-review');
    expect(landChangeStatus(adminLandChange({ reviewed_at: '2026-12-15T00:00:00Z' }))).toBe('shown');
    expect(landChangeStatus(adminLandChange({ origin: 'staff' }))).toBe('shown');
    expect(landChangeStatus(adminLandChange({ dismissed_at: '2026-12-15T00:00:00Z' }))).toBe('removed');
    expect(acresChangeLabel(adminLandChange())).toBe('6,818 → 7,589 ac');
    expect(acresChangeLabel(adminLandChange({ acres_before: null, acres_after: 41 }))).toBe('→ 41 ac');
    expect(acresChangeLabel(adminLandChange({ acres_before: null, acres_after: null }))).toBe('—');
  });

  it('reviews the latest year’s import flags, and offers held years and the next', () => {
    const changes = [
      adminLandChange({ id: 1 }),
      adminLandChange({ id: 2, origin: 'staff' }),
      adminLandChange({ id: 3, season: 2025 }),
    ];
    expect(reviewRows(changes, 2026).map((c) => c.id)).toEqual([1]);
    expect(flagSeasons([2025, 2026], 2026).map((s) => s.value)).toEqual(['2027', '2026', '2025']);
  });

  it('checks the add form and leaves blank fields out of the body', () => {
    const values = {
      landId: '7',
      kind: 'expanded' as const,
      season: '2026',
      acresBefore: 1000,
      acresAfter: '' as const,
      note: '  ',
      sourceUrl: '',
    };
    expect(landChangeFormSchema.safeParse(values).success).toBe(true);
    expect(landChangeBody(values)).toEqual({ public_land_id: 7, season: 2026, kind: 'expanded', acres_before: 1000 });
    expect(landChangeFormSchema.safeParse({ ...values, acresAfter: 900 }).success).toBe(false);
    expect(landChangeFormSchema.safeParse({ ...values, sourceUrl: 'javascript:alert(1)' }).success).toBe(false);
    expect(landChangeFormSchema.safeParse({ ...values, landId: '' }).success).toBe(false);
  });
});
