import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config/env.js';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import { createLogger } from '../../src/lib/logger.js';
import type {
  AdminHuntDetailDto,
  AdminHuntDto,
  AdminHuntSearchResponse,
  AuditPage,
  PublicLandDetail,
} from '../../src/http/rpc.js';
import { ADMIN_ROUTES } from '../helpers/admin-routes.js';
import { authApp, signedInUser, type AuthApp } from '../helpers/auth.js';
import { seedHunts } from '../helpers/hunt-fixture.js';
import { memoryStores } from '../helpers/stores.js';

const errorCode = async (res: Response): Promise<string> =>
  ((await res.json()) as { error: { code: string } }).error.code;

describe('every /api/admin route', () => {
  let ctx: AuthApp;
  let userCookie: string;
  let adminWithoutMfa: string;
  beforeAll(async () => {
    ctx = authApp();
    userCookie = (await signedInUser(ctx, { email: 'user@example.org', role: 'user' })).cookie;
    adminWithoutMfa = (await signedInUser(ctx, { email: 'admin@example.org' })).cookie;
  });

  it('is found by the walk', () => {
    expect(ADMIN_ROUTES.length).toBeGreaterThanOrEqual(20);
    expect(ADMIN_ROUTES).toContainEqual({ method: 'PUT', path: '/api/admin/hunts/1' });
  });

  it.each(ADMIN_ROUTES)('$method $path is 404 while sign-in is off', async ({ method, path }) => {
    const app = createApp({
      config: loadConfig({ LLM_PROVIDER: 'none' }),
      logger: createLogger('error'),
      profile: georgiaProfile,
      llm: null,
      stores: memoryStores(),
    });
    expect((await app.request(path, { method })).status).toBe(404);
  });

  it.each(ADMIN_ROUTES)('$method $path needs a session (401)', async ({ method, path }) => {
    const res = await ctx.request(path, { method, json: method === 'GET' ? undefined : {} });
    expect(res.status).toBe(401);
    expect(res.headers.get('cache-control')).toBe('no-store');
  });

  it.each(ADMIN_ROUTES)('$method $path refuses a role without admin access (403)', async ({ method, path }) => {
    const res = await ctx.request(path, { method, cookie: userCookie, json: method === 'GET' ? undefined : {} });
    expect(res.status).toBe(403);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await errorCode(res)).toBe('FORBIDDEN');
  });

  it.each(ADMIN_ROUTES)('$method $path requires MFA', async ({ method, path }) => {
    const res = await ctx.request(path, { method, cookie: adminWithoutMfa, json: method === 'GET' ? undefined : {} });
    expect(res.status).toBe(403);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await errorCode(res)).toBe('MFA_REQUIRED');
  });
});

describe('editing through the staff API', () => {
  let ctx: AuthApp;
  let cookie: string;
  let labels: Map<string, number>;
  beforeAll(async () => {
    ctx = authApp();
    labels = await seedHunts(ctx.stores);
    cookie = (await signedInUser(ctx, { email: 'editor@example.org', totp: true })).cookie;
  });

  const call = (path: string, init: { method?: string; json?: unknown } = {}) =>
    ctx.request(`/api/admin${path}`, { ...init, cookie });

  it('finds, edits, protects against stale edits, reverts and audits a hunt', async () => {
    const search = await call('/hunts/search', { json: { q: 'nearDeerArchery', season: 2026 } });
    expect(search.status).toBe(200);
    const found = ((await search.json()) as AdminHuntSearchResponse).hunts;
    expect(found.map((h) => h.id)).toEqual([labels.get('nearDeerArchery')]);
    const hunt = found[0];
    if (!hunt) throw new Error('hunt not found');
    expect(hunt).toMatchObject({ origin: 'import', version: 1, revertible: false });

    const edit = {
      location_type: hunt.location_type,
      location_name: hunt.location_name,
      public_land_id: hunt.public_land_id,
      counties: hunt.counties,
      animal: hunt.animal,
      weapon_type: hunt.weapon_type,
      start_date: hunt.start_date,
      end_date: '2026-10-18',
      specifications: ['Quota', 'Youth', 'Quota: 30'],
      bag_limit_notes: 'Corrected from the DNR website',
      source_page: hunt.source_page,
      source_text: hunt.source_text,
      version: 1,
    };
    const saved = await call(`/hunts/${String(hunt.id)}`, { method: 'PUT', json: edit });
    expect(saved.status).toBe(200);
    expect(await saved.json()).toMatchObject({ origin: 'manual', version: 2, edited_by: 'editor@example.org' });

    const stale = await call(`/hunts/${String(hunt.id)}`, { method: 'PUT', json: { ...edit, bag_limit_notes: 'x' } });
    expect(stale.status).toBe(409);
    expect(await errorCode(stale)).toBe('CONFLICT');

    const invalid = await call(`/hunts/${String(hunt.id)}`, {
      method: 'PUT',
      json: { ...edit, version: 2, start_date: null, end_date: null, specifications: [] },
    });
    expect(invalid.status).toBe(400);

    // The public search sees the change at once.
    const pub = await ctx.request('/api/hunts/search', {
      json: { location_name: hunt.location_name, animal: 'Deer', weapon: 'Archery', season: 2026 },
    });
    expect(((await pub.json()) as { hunts: { end_date: string }[] }).hunts[0]?.end_date).toBe('2026-10-18');

    const reverted = await call(`/hunts/${String(hunt.id)}/revert`, { json: { version: 2 } });
    expect(await reverted.json()).toMatchObject({ origin: 'import', version: 3, end_date: '2026-10-16' });

    const audit = (await (await call(`/audit?entity=hunt&entity_id=${String(hunt.id)}`)).json()) as AuditPage;
    expect(audit.entries.map((e) => e.action)).toEqual(['hunt.revert', 'hunt.update']);
    expect(audit.entries[0]?.actorLabel).toBe('editor@example.org');
  });

  it('shows newer booklet data on a staff row, filters by it, and dismisses or accepts it', async () => {
    const id = labels.get('nearDeerArchery') ?? 0;
    const path = `/hunts/${String(id)}`;
    const read = async (): Promise<AdminHuntDetailDto> => (await (await call(path)).json()) as AdminHuntDetailDto;
    const reimport = async (sourceText: string): Promise<void> => {
      const exported = await ctx.stores.hunts.exportSeason(2026);
      await ctx.stores.hunts.importSeason({
        ...exported,
        records: exported.records.map((r) =>
          r.origin === 'manual' ? { ...r, origin: 'import', source_text: sourceText, bag_limit_notes: '' } : r,
        ),
      });
    };

    const hunt = await read();
    expect(hunt).toMatchObject({ has_pending_import: false, pending_import: null });
    const { version } = hunt;
    const edit = {
      location_type: hunt.location_type,
      location_name: hunt.location_name,
      public_land_id: hunt.public_land_id,
      counties: hunt.counties,
      animal: hunt.animal,
      weapon_type: hunt.weapon_type,
      start_date: hunt.start_date,
      end_date: hunt.end_date,
      specifications: hunt.specifications_text.split('; '),
      bag_limit_notes: 'Staff note',
      source_page: hunt.source_page,
      source_text: hunt.source_text,
      version,
    };
    expect((await call(path, { method: 'PUT', json: edit })).status).toBe(200);

    await reimport('first reprint');
    const waiting = await read();
    expect(waiting).toMatchObject({
      origin: 'manual',
      version: version + 1,
      bag_limit_notes: 'Staff note',
      has_pending_import: true,
      pending_import: { values: { source_text: 'first reprint', bag_limit_notes: '' } },
    });
    expect(waiting.pending_import?.import_id).toBeGreaterThan(1);
    const filtered = await call('/hunts/search', { json: { pending: true, season: 2026, when: 'any' } });
    expect(((await filtered.json()) as AdminHuntSearchResponse).hunts.map((h) => h.id)).toEqual([id]);

    const dismissed = await call(`${path}/pending/dismiss`, { json: { version: waiting.version } });
    expect(await dismissed.json()).toMatchObject({ bag_limit_notes: 'Staff note', pending_import: null });
    expect((await call(`${path}/pending/dismiss`, { json: { version: waiting.version } })).status).toBe(409);

    await reimport('second reprint');
    const again = await read();
    expect(again.pending_import?.values.source_text).toBe('second reprint');
    const accepted = await call(`${path}/pending/accept`, { json: { version: again.version } });
    expect(await accepted.json()).toMatchObject({
      origin: 'import',
      version: again.version + 1,
      source_text: 'second reprint',
      bag_limit_notes: '',
      has_pending_import: false,
      pending_import: null,
    });

    const audit = (await (await call(`/audit?entity=hunt&entity_id=${String(id)}`)).json()) as AuditPage;
    expect(audit.entries.slice(0, 2).map((e) => e.action)).toEqual(['hunt.accept-import', 'hunt.dismiss-import']);
  });

  it('adds and deletes a hunt by hand', async () => {
    const created = await call('/hunts', {
      json: {
        season_start_year: 2026,
        location_type: 'WMA',
        location_name: 'Far WMA',
        public_land_id: null,
        counties: [],
        animal: 'Feral Hog',
        weapon_type: 'Firearms',
        start_date: null,
        end_date: null,
        specifications: ['Dates Not Published'],
        bag_limit_notes: '',
        source_page: 12,
        source_text: '',
      },
    });
    expect(created.status).toBe(201);
    const { id } = (await created.json()) as AdminHuntDto;
    expect((await call(`/hunts/${String(id)}?version=1`, { method: 'DELETE' })).status).toBe(200);
    expect((await call(`/hunts/${String(id)}`)).status).toBe(404);
  });

  it('edits lookups and public lands, validating uploaded shapes', async () => {
    const animals = (await (await call('/lookups/animal')).json()) as { entries: { name: string }[] };
    expect(animals.entries.map((e) => e.name)).toContain('Deer');
    expect((await call('/lookups/specification')).status).toBe(400);
    expect((await call('/lookups/animal', { json: { name: 'deer' } })).status).toBe(409);

    const lands = (await (await call('/public-lands')).json()) as { lands: PublicLandDetail[] };
    const far = lands.lands.find((l) => l.name === 'Far WMA');
    if (!far) throw new Error('Far WMA not found');
    const open = await call(`/public-lands/${String(far.id)}/geometries`, {
      method: 'PUT',
      json: {
        version: far.version,
        source: 'bounds.geojson',
        geojson: {
          type: 'Polygon',
          coordinates: [
            [
              [0, 0],
              [1, 0],
              [1, 1],
              [0, 1],
            ],
          ],
        },
      },
    });
    expect(open.status).toBe(400);
    const ok = await call(`/public-lands/${String(far.id)}/geometries`, {
      method: 'PUT',
      json: {
        version: far.version,
        source: 'bounds.geojson',
        geojson: {
          type: 'Polygon',
          coordinates: [
            [
              [-84.1, 33.4],
              [-83.9, 33.4],
              [-83.9, 33.6],
              [-84.1, 33.4],
            ],
          ],
        },
      },
    });
    expect(ok.status).toBe(200);
    expect(((await ok.json()) as PublicLandDetail).version).toBe(far.version + 1);

    // Staff's own amenities: validated links, the land's version, and back to DNR's.
    const amenities = `/public-lands/${String(far.id)}/amenities`;
    expect(await (await call(amenities)).json()).toEqual({ version: far.version + 1, dnr: null, staff: null });
    const values = { camping: true, ada: false, boat_ramp: false, dnr_url: null, lodging_url: null };
    const script = { ...values, version: far.version + 1, dnr_url: 'javascript:alert(1)' };
    expect((await call(amenities, { method: 'PUT', json: script })).status).toBe(400);
    expect((await call(amenities, { method: 'PUT', json: { ...values, version: far.version } })).status).toBe(409);
    const set = await call(amenities, { method: 'PUT', json: { ...values, version: far.version + 1 } });
    expect(set.status).toBe(200);
    expect(await set.json()).toMatchObject({ version: far.version + 2, staff: { camping: true } });
    const cleared = await call(`${amenities}?version=${String(far.version + 2)}`, { method: 'DELETE' });
    expect(await cleared.json()).toMatchObject({ version: far.version + 3, staff: null });

    const overview = await call('/overview');
    expect(overview.headers.get('cache-control')).toBe('no-store');
    expect(await overview.json()).toMatchObject({ publicLands: { total: 3, withoutLocation: 1 } });
  });
});
