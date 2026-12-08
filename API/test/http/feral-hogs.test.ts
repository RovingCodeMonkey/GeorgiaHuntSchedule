import { beforeEach, describe, expect, it } from 'vitest';
import type { HuntInput } from '../../src/domain/stores.js';
import type { FeralHogsDto } from '../../src/http/routes/admin/public-lands.js';
import type { HuntSearchResponse, PublicLandDto } from '../../src/http/rpc.js';
import { authApp, signedInUser, type AuthApp } from '../helpers/auth.js';

const hunt = (overrides: Partial<HuntInput> = {}): HuntInput => ({
  location_type: 'WMA',
  location_name: 'Hog WMA',
  counties: ['Bibb'],
  animal: 'Deer',
  weapon_type: 'Archery',
  start_date: '2026-09-12',
  end_date: '2026-10-09',
  specifications: [],
  bag_limit_notes: '',
  source_page: 40,
  source_text: 'Archery Sept. 12 - Oct. 9',
  publicLandKey: 'HOG WMA',
  ...overrides,
});

describe('feral hogs over HTTP', () => {
  let ctx: AuthApp;
  let cookie: string;
  let landId: number;

  beforeEach(async () => {
    ctx = authApp();
    await ctx.stores.publicLands.upsertLands([
      { name: 'Hog WMA', locationType: 'WMA', zones: [], counties: [], position: null },
    ]);
    await ctx.stores.hunts.importSeason({
      seasonStartYear: 2026,
      sourceFile: '2026.pdf',
      fileSha256: '2026',
      llmCalls: 0,
      warnings: [],
      records: [
        hunt(),
        hunt({ animal: 'Turkey', weapon_type: 'Not Specified', start_date: '2027-03-21', end_date: '2027-05-15' }),
      ],
    });
    landId = (await ctx.stores.publicLands.listDetailed())[0]?.id ?? 0;
    cookie = (await signedInUser(ctx, { totp: true })).cookie;
  });

  const search = async (json: object): Promise<HuntSearchResponse> =>
    (await (await ctx.request('/api/hunts/search', { json })).json()) as HuntSearchResponse;
  const hogPage = async (): Promise<FeralHogsDto> =>
    (await (
      await ctx.request(`/api/admin/public-lands/${String(landId)}/feral-hogs`, { cookie })
    ).json()) as FeralHogsDto;

  it('marks a land, then shows its hog hunts only to searches for hogs', async () => {
    const before = await hogPage();
    // A land under one name is only the whole land.
    expect(before.sections.map((s) => [s.location_name, s.status, s.hog_hunts_if_yes])).toEqual([['', 'unknown', 2]]);

    const res = await ctx.request(`/api/admin/public-lands/${String(landId)}/feral-hogs`, {
      method: 'PUT',
      cookie,
      json: { version: before.version, marks: [{ location_name: '', status: 'yes', note: 'Seen on cameras' }] },
    });
    expect(res.status).toBe(200);
    const after = (await res.json()) as FeralHogsDto;
    expect(after.version).toBe(before.version + 1);
    expect(after.sections[0]).toMatchObject({
      status: 'yes',
      source: 'staff',
      hog_hunts: 2,
      mark: { status: 'yes', note: 'Seen on cameras' },
    });

    // A stale version is a 409.
    const stale = await ctx.request(`/api/admin/public-lands/${String(landId)}/feral-hogs`, {
      method: 'PUT',
      cookie,
      json: { version: before.version, marks: [{ location_name: '', status: null }] },
    });
    expect(stale.status).toBe(409);

    expect((await search({ season: [2026] })).hunts.map((h) => h.animal).sort()).toEqual(['Deer', 'Turkey']);
    const hogs = await search({ season: [2026], animal: ['Feral Hog'], weapon: ['Turkey Weapons'] });
    expect(hogs.hunts).toHaveLength(1);
    expect(hogs.hunts[0]?.hog_rule).toEqual({
      seasons: [{ animal: 'Turkey', weapon_type: 'Not Specified', start_date: '2027-03-21', end_date: '2027-05-15' }],
    });
    expect((await search({ season: [2026] })).hunts.every((h) => h.hog_rule === null)).toBe(true);

    const land = (await (await ctx.request(`/api/public-lands/${String(landId)}`)).json()) as PublicLandDto;
    expect(land.feralHogs).toEqual({ status: 'yes', animal: 'Feral Hog', sections_without: [] });

    const list = (await (await ctx.request('/api/admin/public-lands', { cookie })).json()) as {
      lands: { id: number; hogs: string }[];
    };
    expect(list.lands.find((l) => l.id === landId)?.hogs).toBe('yes');

    // Staff can't edit a generated hog row.
    const row = hogs.hunts[0];
    const del = await ctx.request(`/api/admin/hunts/${String(row?.id)}?version=1`, { method: 'DELETE', cookie });
    expect(del.status).toBe(409);
  });

  it('refuses a section named twice', async () => {
    const { version } = await hogPage();
    const res = await ctx.request(`/api/admin/public-lands/${String(landId)}/feral-hogs`, {
      method: 'PUT',
      cookie,
      json: {
        version,
        marks: [
          { location_name: 'Hog WMA', status: 'yes' },
          { location_name: 'hog wma', status: 'no' },
        ],
      },
    });
    expect(res.status).toBe(400);
  });
});
