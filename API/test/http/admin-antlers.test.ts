import { describe, expect, it } from 'vitest';
import { ANTLERS_FORMAT, type AntlerArea, type AntlersSeed } from '../../src/domain/antlers.js';
import type { DataLoad, DataSourceSummary, SourceCurrent } from '../../src/domain/data-sources.js';
import type { LandAntlersDto } from '../../src/http/routes/admin/public-lands.js';
import { authApp, signedInUser, type AuthApp } from '../helpers/auth.js';

const LANDS = '/api/admin/public-lands';
const DATA = '/api/admin/data';
const at = (inches: number, eighths = 0): number => inches * 8 + eighths;

const list = (areas: AntlerArea[]): AntlersSeed => ({
  format: ANTLERS_FORMAT,
  source: { name: 'Georgia Outdoor News', url: null },
  areas,
  counties: [{ county: 'Jasper', score_eighths: at(188), non_typical: false, method: null }],
});
const area = (name: string, inches: number): AntlerArea => ({
  name,
  score_eighths: at(inches),
  non_typical: false,
  method: 'Firearms',
  estimate: false,
});

describe('staff antler scores over HTTP', () => {
  const fresh = async (): Promise<{ ctx: AuthApp; cookie: string; landId: number }> => {
    const ctx = authApp();
    await ctx.stores.publicLands.upsertLands([
      {
        name: 'Cedar Creek WMA',
        locationType: 'WMA',
        zones: [],
        counties: ['Jasper', 'Putnam'],
        position: { lat: 33.2, lon: -83.5 },
      },
    ]);
    const land = (await ctx.stores.publicLands.listDetailed()).find((l) => l.name === 'Cedar Creek WMA');
    if (!land) throw new Error('land missing');
    // Square miles, so the app can work out its estimate.
    await ctx.stores.areaHarvest.fillCountyAreas(
      new Map([
        ['jasper', 400],
        ['putnam', 400],
      ]),
    );
    const { cookie } = await signedInUser(ctx, { totp: true });
    return { ctx, cookie, landId: land.id };
  };
  const body = (version: number, inches: number) => ({
    version,
    kind: 'scored',
    score_eighths: at(inches),
    non_typical: false,
    method: 'Archery',
    reason: 'Seen the score sheet',
  });

  it('sets and clears a staff score, checking the version and keeping an audit trail', async () => {
    const { ctx, cookie, landId } = await fresh();
    const path = `${LANDS}/${String(landId)}/antlers`;

    const first = await ctx.request(path, { cookie });
    expect(first.status).toBe(200);
    const before = (await first.json()) as LandAntlersDto;
    expect(before.staff).toBeNull();
    expect(before).toMatchObject({ listedAt: null, limits: { min: at(60), max: at(260) } });

    const set = await ctx.request(path, { method: 'PUT', json: body(before.version, 161), cookie });
    expect(set.status).toBe(200);
    const after = (await set.json()) as LandAntlersDto;
    expect(after.staff).toMatchObject({ kind: 'scored', score_eighths: at(161), method: 'Archery' });
    expect(after.effective).toMatchObject({ source: 'staff', score_eighths: at(161) });
    expect(after.version).toBeGreaterThan(before.version);

    // The version read before the change is stale now.
    const stale = await ctx.request(path, { method: 'PUT', json: body(before.version, 170), cookie });
    expect(stale.status).toBe(409);
    const staleClear = await ctx.request(`${path}?version=${String(before.version)}`, { method: 'DELETE', cookie });
    expect(staleClear.status).toBe(409);

    const bad = await ctx.request(path, { method: 'PUT', json: { ...body(after.version, 161), reason: '' }, cookie });
    expect(bad.status).toBe(400);

    // Outside 60–260″ is a typo, as in a list.
    const typo = await ctx.request(path, { method: 'PUT', json: body(after.version, 1345), cookie });
    expect(typo.status).toBe(400);

    const cleared = await ctx.request(`${path}?version=${String(after.version)}`, { method: 'DELETE', cookie });
    expect(cleared.status).toBe(200);
    const gone = (await cleared.json()) as LandAntlersDto;
    expect(gone.staff).toBeNull();
    // With no list or staff score, the land falls back to the app's estimate.
    expect(gone.effective?.source).toBe('calculated');

    const audit = await ctx.stores.audit.list({ limit: 20 });
    expect(audit.entries.map((e) => e.action).filter((a) => a.startsWith('antlers.'))).toEqual([
      'antlers.clear',
      'antlers.set',
    ]);
  });

  it('answers 404 for a land that does not exist and refuses signed-out callers', async () => {
    const { ctx, cookie } = await fresh();
    expect((await ctx.request(`${LANDS}/999999/antlers`, { cookie })).status).toBe(404);
    expect((await ctx.request(`${LANDS}/1/antlers`)).status).toBe(401);
  });

  it('refuses to apply a list that clashes with a staff score until staff answer', async () => {
    const { ctx, cookie, landId } = await fresh();
    const path = `${LANDS}/${String(landId)}/antlers`;
    const upload = async (seed: AntlersSeed): Promise<DataLoad> => {
      const form = new FormData();
      form.set('file', new File([JSON.stringify(seed)], 'list.json'));
      const res = await ctx.request(`${DATA}/sources/antlers/upload`, { body: form, cookie });
      if (res.status !== 201) throw new Error(`upload answered ${String(res.status)}: ${await res.text()}`);
      return (await res.json()) as DataLoad;
    };

    // The list scores Cedar Creek; staff then change it by hand.
    const firstLoad = await upload(list([area('Cedar Creek WMA', 150)]));
    expect((await ctx.request(`${DATA}/loads/${String(firstLoad.id)}/apply`, { json: {}, cookie })).status).toBe(200);
    const { version } = (await (await ctx.request(path, { cookie })).json()) as LandAntlersDto;
    expect((await ctx.request(path, { method: 'PUT', json: body(version, 161), cookie })).status).toBe(200);

    // A new list with another score for it clashes.
    const load = await upload(list([area('Cedar Creek WMA', 155)]));
    expect(load.preview.clashes).toHaveLength(1);
    const refused = await ctx.request(`${DATA}/loads/${String(load.id)}/apply`, { json: {}, cookie });
    expect(refused.status).toBe(409);
    const source = async (): Promise<DataSourceSummary | undefined> =>
      ((await (await ctx.request(`${DATA}/sources`, { cookie })).json()) as DataSourceSummary[]).find(
        (s) => s.key === 'antlers',
      );
    expect(await source()).toMatchObject({
      clash: { loadId: load.id, open: 1 },
      badge: { kind: 'clash', label: '1 clash' },
    });

    const choices = `${DATA}/loads/${String(load.id)}/choices`;
    const seen = load.preview.clashes?.[0]?.staff.updatedAt ?? '';

    // Staff's score moves while someone looks at the load: the load asks about the new one, and an
    // answer to the old one is refused.
    await new Promise((resolve) => setTimeout(resolve, 5));
    const { version: moved } = (await (await ctx.request(path, { cookie })).json()) as LandAntlersDto;
    expect((await ctx.request(path, { method: 'PUT', json: body(moved, 170), cookie })).status).toBe(200);
    const late = { choices: { [landId]: { choice: 'staff', staff_updated_at: seen } } };
    expect((await ctx.request(choices, { method: 'PUT', json: late, cookie })).status).toBe(409);
    const asked = (await (await ctx.request(`${DATA}/loads/${String(load.id)}`, { cookie })).json()) as DataLoad;
    const staffNow = asked.preview.clashes?.[0]?.staff;
    expect(staffNow?.score_eighths).toBe(at(170));
    const answer = { choice: 'list', staff_updated_at: staffNow?.updatedAt };

    const unknown = await ctx.request(choices, { method: 'PUT', json: { choices: { '999999': answer } }, cookie });
    expect(unknown.status).toBe(400);
    const badChoice = await ctx.request(choices, {
      method: 'PUT',
      json: { choices: { [landId]: { ...answer, choice: 'maybe' } } },
      cookie,
    });
    expect(badChoice.status).toBe(400);

    const answered = await ctx.request(choices, { method: 'PUT', json: { choices: { [landId]: answer } }, cookie });
    expect(answered.status).toBe(200);
    expect(((await answered.json()) as DataLoad).choices).toMatchObject({ [landId]: { choice: 'list' } });
    expect(await source()).toMatchObject({ clash: null, badge: { kind: 'review' } });

    expect((await ctx.request(`${DATA}/loads/${String(load.id)}/apply`, { json: {}, cookie })).status).toBe(200);
    const now = (await (await ctx.request(path, { cookie })).json()) as LandAntlersDto;
    expect(now.staff).toBeNull();
    expect(now.effective).toMatchObject({ source: 'list', score_eighths: at(155) });
    expect(now.listedAt).not.toBeNull();
  });

  it('drops a clash when staff remove their score on the land page', async () => {
    const { ctx, cookie, landId } = await fresh();
    const path = `${LANDS}/${String(landId)}/antlers`;
    const { version } = (await (await ctx.request(path, { cookie })).json()) as LandAntlersDto;
    const set = (await (
      await ctx.request(path, { method: 'PUT', json: body(version, 161), cookie })
    ).json()) as LandAntlersDto;
    const input = list([area('Cedar Creek WMA', 155)]);
    const load = (await (
      await ctx.request(`${DATA}/sources/antlers/form`, { json: { input }, cookie })
    ).json()) as DataLoad;
    expect(load.openClashCount).toBe(1);
    await ctx.request(`${path}?version=${String(set.version)}`, { method: 'DELETE', cookie });
    const now = (await (await ctx.request(`${DATA}/loads/${String(load.id)}`, { cookie })).json()) as DataLoad;
    expect(now).toMatchObject({ status: 'staged', openClashCount: 0, preview: { clashes: [] } });
  });

  it('starts the form from the list in use, stages what it sends, and gives the other lands’ scores', async () => {
    const { ctx, cookie, landId } = await fresh();
    await ctx.stores.publicLands.upsertLands([
      { name: 'Ocmulgee WMA', locationType: 'WMA', zones: [], counties: ['Jasper'], position: null },
    ]);
    const current = `${DATA}/sources/antlers/current`;
    expect(((await (await ctx.request(current, { cookie })).json()) as SourceCurrent).input).toBeNull();

    const input = list([area('Cedar Creek WMA', 150), area('Ocmulgee WMA', 162)]);
    const staged = await ctx.request(`${DATA}/sources/antlers/form`, { json: { input }, cookie });
    expect(staged.status).toBe(201);
    const load = (await staged.json()) as DataLoad;
    expect(load).toMatchObject({ origin: 'form', status: 'staged', counts: { added: 2 } });
    expect((await ctx.request(`${DATA}/loads/${String(load.id)}/apply`, { json: {}, cookie })).status).toBe(200);
    expect(((await (await ctx.request(current, { cookie })).json()) as SourceCurrent).input).toEqual(input);

    const dto = (await (await ctx.request(`${LANDS}/${String(landId)}/antlers`, { cookie })).json()) as LandAntlersDto;
    expect(dto.effective?.score_eighths).toBe(at(150));
    expect(dto.otherScores).toEqual([at(162)]);

    const bad = await ctx.request(`${DATA}/sources/antlers/form`, { json: { input: { areas: 'x' } }, cookie });
    expect(bad.status).toBe(400);
  });
});
