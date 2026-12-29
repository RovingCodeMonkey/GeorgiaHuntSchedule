import { readdir } from 'node:fs/promises';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SourceProbes } from '../../src/domain/data-checks.js';
import { MAX_UNFINISHED_JOBS, type Job, type JobList } from '../../src/domain/jobs.js';
import type { PublishedLandShapes } from '../../src/domain/land-outlines.js';
import type * as PermissionsModule from '../../src/domain/permissions.js';
import { openDatabase } from '../../src/infra/db/index.js';
import { APP_URL, authApp, signedInUser, type AuthApp } from '../helpers/auth.js';
import { summaryPdf } from '../helpers/bear-pdf.js';
import { miniBooklet } from '../helpers/booklet-pdf.js';
import { resultOf, testJobs, type TestJobs } from '../helpers/jobs.js';

/** Resources the signed-in staff member has lost: today's only staff role holds every one. */
const lost = new Set<string>();
vi.mock('../../src/domain/permissions.js', async (importOriginal) => {
  const actual = await importOriginal<typeof PermissionsModule>();
  return {
    ...actual,
    hasPermission: (role: string | null | undefined, requested: PermissionsModule.Permissions): boolean =>
      !Object.keys(requested).some((resource) => lost.has(resource)) && actual.hasPermission(role, requested),
  };
});

const IMPORTS = '/api/admin/imports';
const JOBS = '/api/admin/jobs';
const BEAR_UPLOAD = '/api/admin/data/sources/bear/upload';

describe('staff background jobs over HTTP', () => {
  let jobs: TestJobs;
  let ctx: AuthApp;
  let cookie: string;
  let userId: string;

  beforeEach(async () => {
    lost.clear();
    const database = openDatabase('sqlite::memory:');
    jobs = await testJobs(database.stores);
    ctx = authApp({}, { jobs: jobs.jobs }, database);
    ({ cookie, userId } = await signedInUser(ctx, { totp: true }));
  });
  afterEach(async () => {
    jobs.tasks.release();
    await jobs.jobs.idle();
    await jobs.remove();
  });

  const booklet = async (fields: Record<string, string> = {}, name = 'regs.pdf'): Promise<FormData> => {
    const body = new FormData();
    body.set('file', new Blob([await miniBooklet()], { type: 'application/pdf' }), name);
    for (const [key, value] of Object.entries({ use_llm: 'false', force: 'true', ...fields })) body.set(key, value);
    return body;
  };
  const upload = async (body: FormData, as = cookie): Promise<Response> =>
    ctx.request(IMPORTS, { method: 'POST', cookie: as, body });
  const start = async (fields: Record<string, string> = {}): Promise<Job> => {
    const res = await upload(await booklet(fields));
    expect(res.status).toBe(202);
    return (await res.json()) as Job;
  };
  /** An upload that counts how often the server read from it. */
  const sendCounted = async (
    headers: Record<string, string>,
    path = IMPORTS,
  ): Promise<{ res: Response; reads: number }> => {
    let reads = 0;
    const body = new ReadableStream(
      {
        pull: (controller) => {
          reads += 1;
          controller.enqueue(new Uint8Array(100));
          if (reads === 10) controller.close();
        },
      },
      { highWaterMark: 0 },
    );
    const type = { Origin: APP_URL, 'Content-Type': 'multipart/form-data; boundary=x' };
    const init = { method: 'POST', headers: { ...type, ...headers }, body, duplex: 'half' } as RequestInit;
    return { res: await ctx.app.request(path, init), reads };
  };
  const get = (path: string, as = cookie): Promise<Response> => ctx.request(path, { cookie: as });
  const messageOf = async (res: Response): Promise<string> =>
    ((await res.json()) as { error: { message: string } }).error.message;

  it('shows how a job is going, and its result once it has ended', async () => {
    jobs.tasks.hold();
    const { id } = await start({ season_start_year: '2026' });
    await vi.waitFor(async () => {
      expect(await (await get(`${JOBS}/${String(id)}`)).json()).toMatchObject({ status: 'running', key: '2026' });
    });
    jobs.tasks.release();
    await jobs.ended(id);

    const res = await get(`${JOBS}/${String(id)}`);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const job = (await res.json()) as Job;
    expect(job).toMatchObject({ status: 'done', error: null, progress: { step: 'storing' } });
    expect(resultOf(job, 'booklet-import').import?.rowsInserted).toBeGreaterThan(0);
    // Nothing a browser doesn't need: no path on the server, and nobody's account.
    expect(Object.keys(job).sort()).toEqual(
      [
        'createdAt',
        'error',
        'fileName',
        'finishedAt',
        'id',
        'key',
        'kind',
        'progress',
        'result',
        'startedAt',
        'status',
      ].sort(),
    );
    const list = (await (await get(JOBS)).json()) as JobList;
    expect(list.jobs).toEqual([job]);
  });

  it('refuses someone without the permission before their upload is read', async () => {
    const visitor = (await signedInUser(ctx, { email: 'hunter@example.org', role: 'user' })).cookie;
    lost.add('import');
    // Without a length, a body can only be measured by reading it: that is for staff alone.
    const senders: readonly { headers: Record<string, string>; status: number }[] = [
      { headers: { Cookie: '' }, status: 401 },
      { headers: { Cookie: visitor }, status: 403 },
      { headers: { Cookie: cookie, 'Content-Length': '1000' }, status: 403 },
    ];
    for (const { status, headers } of senders) {
      const { res, reads } = await sendCounted(headers);
      expect(res.status).toBe(status);
      expect(reads).toBe(0);
    }
    expect(await ctx.stores.jobs.get(1)).toBeNull();
  });

  it('answers the same for a job that isn’t there and one of a kind the person may not start', async () => {
    const { id } = await start();
    await jobs.ended(id);
    lost.add('import');
    const answers = await Promise.all(
      [`${JOBS}/${String(id)}`, `${JOBS}/${String(id)}/rows`, `${JOBS}/999`, `${JOBS}/999/rows`].map(async (path) => {
        const res = await get(path);
        return { status: res.status, text: (await messageOf(res)).replace(/\d+/, 'N') };
      }),
    );
    expect(new Set(answers.map((a) => JSON.stringify(a)))).toEqual(
      new Set([JSON.stringify({ status: 404, text: 'No job N' })]),
    );
    expect(await (await get(JOBS)).json()).toEqual({ jobs: [] });
    lost.add('data');
    expect((await get(JOBS)).status).toBe(403);
  });

  it('refuses a second import of the same year, naming the first, so one click too many imports once', async () => {
    jobs.tasks.hold();
    const [a, b] = await Promise.all([upload(await booklet()), upload(await booklet())]);
    expect([a.status, b.status].sort()).toEqual([202, 409]);
    expect(await messageOf(a.status === 409 ? a : b)).toContain('(job 1)');
    // The first one's year isn't known yet, so it may be this one.
    expect((await upload(await booklet({ season_start_year: '2025' }))).status).toBe(409);
    jobs.tasks.release();
    await jobs.ended(1);
    expect(await ctx.stores.hunts.listImports()).toHaveLength(1);
    expect((await ctx.stores.audit.list({ entity: 'import' })).total).toBe(1);
    // Free again, for the same year too.
    expect((await upload(await booklet())).status).toBe(202);
  });

  it('refuses more jobs than may wait, before the upload is read, and keeps no file of them', async () => {
    jobs.tasks.hold();
    for (let i = 0; i < MAX_UNFINISHED_JOBS; i += 1) await start({ season_start_year: String(2020 + i) });
    const { res: refused, reads } = await sendCounted({ Cookie: cookie, 'Content-Length': '1000' });
    expect(refused.status).toBe(429);
    expect(refused.headers.get('retry-after')).toBe('60');
    expect(reads).toBe(0);
    expect((await readdir(jobs.dir)).filter((name) => name.endsWith('.pdf'))).toHaveLength(MAX_UNFINISHED_JOBS);
  });

  describe('an uploaded bear summary, which is no job', () => {
    const uploadBear = async (bytes: Uint8Array): Promise<Response> => {
      const body = new FormData();
      body.set('file', new Blob([new Uint8Array(bytes)], { type: 'application/pdf' }), 'bear.pdf');
      body.set('season', '2026');
      body.set('source_url', 'https://georgiawildlife.com/bear-2026.pdf');
      return ctx.request(BEAR_UPLOAD, { method: 'POST', cookie, body });
    };

    it('is read by the thread, and answered with its preview at once', async () => {
      const res = await uploadBear(await summaryPdf());
      expect(res.status).toBe(201);
      expect(await res.json()).toMatchObject({ origin: 'upload', status: 'staged', seasonStartYear: 2026 });
      expect(jobs.tasks.ran.map((task) => task.type)).toEqual(['pdf-text']);
      expect(await (await get(JOBS)).json()).toEqual({ jobs: [] });
    });

    it('doesn’t wait for a booklet import: the answer says what is running', async () => {
      jobs.tasks.hold();
      const { id } = await start();
      await vi.waitFor(async () => {
        expect(await (await get(`${JOBS}/${String(id)}`)).json()).toMatchObject({ status: 'running' });
      });
      const refused = await uploadBear(await summaryPdf());
      expect(refused.status).toBe(409);
      expect(await messageOf(refused)).toContain('because a booklet is being imported. Try again');
      jobs.tasks.release();
      expect((await jobs.ended(id)).status).toBe('done');
      expect((await uploadBear(await summaryPdf())).status).toBe(201);
    });

    it('takes one of two at once', async () => {
      const pdf = await summaryPdf();
      jobs.tasks.hold();
      const both = [uploadBear(pdf), uploadBear(pdf)];
      const refused = await Promise.race(both);
      expect(refused.status).toBe(409);
      expect(await messageOf(refused)).toContain('another PDF is being read');
      jobs.tasks.release();
      expect((await Promise.all(both)).map((res) => res.status).sort()).toEqual([201, 409]);
    });

    it('refuses a file that isn’t a PDF before any thread, and one that can’t be read', async () => {
      const words = new TextEncoder();
      const notPdf = await uploadBear(words.encode('hello'));
      expect(notPdf.status).toBe(422);
      expect(jobs.tasks.ran).toEqual([]);
      const damaged = await uploadBear(words.encode('%PDF-1.7 and nothing else'));
      expect(damaged.status).toBe(422);
      expect(await messageOf(notPdf)).toBe('Uploaded file is not a readable PDF');
      expect(await messageOf(damaged)).toBe('Failed to read text from PDF');
    });

    it('isn’t even received from someone who may not stage data', async () => {
      lost.add('data');
      const { res, reads } = await sendCounted({ Cookie: cookie, 'Content-Length': '1000' }, BEAR_UPLOAD);
      expect(res.status).toBe(403);
      expect(reads).toBe(0);
    });
  });

  it('counts uploads against the hourly limit even when nothing is started', async () => {
    const notPdf = (): FormData => {
      const body = new FormData();
      body.set('file', new Blob(['hello'], { type: 'application/pdf' }), 'regs.pdf');
      return body;
    };
    const statuses: number[] = [];
    for (let i = 0; i < 11; i += 1) statuses.push((await upload(notPdf())).status);
    expect(statuses).toEqual([...Array<number>(10).fill(422), 429]);
    expect(await readdir(jobs.dir)).toEqual([]);
  });

  it('refuses a file with a name too long to show, for an import and for page pictures', async () => {
    const pdf = await booklet({}, `${'x'.repeat(197)}.pdf`);
    for (const path of [IMPORTS, '/api/admin/booklets/2026/pdf']) {
      const res = await ctx.request(path, { method: 'POST', cookie, body: pdf });
      expect(res.status).toBe(400);
      expect(await res.text()).toContain('longer than 200 characters');
    }
    expect(await ctx.stores.jobs.get(1)).toBeNull();
    expect((await upload(await booklet({}, `${'x'.repeat(196)}.pdf`))).status).toBe(202);
  });

  it('names server files itself, whatever the upload is called, and deletes the upload when the job ends', async () => {
    jobs.tasks.hold();
    const res = await upload(await booklet({}, '..\\..\\evil/../"name.pdf'));
    const { id } = (await res.json()) as Job;
    expect(await readdir(jobs.dir)).toEqual([`job-${String(id)}.pdf`]);
    jobs.tasks.release();
    await jobs.ended(id);
    expect((await readdir(jobs.dir)).sort()).toEqual([`job-${String(id)}-rows.csv`, `job-${String(id)}-rows.xlsx`]);
    const rows = await get(`${JOBS}/${String(id)}/rows?format=csv`);
    expect(rows.headers.get('content-disposition')).toMatch(/^attachment; filename="[^"\\]*-output\.csv"$/);
  });

  it('says only our own words about a PDF that can’t be read, and takes the next one', async () => {
    const body = new FormData();
    body.set('file', new Blob(['%PDF-1.7 secret words, then nothing'], { type: 'application/pdf' }), 'regs.pdf');
    body.set('use_llm', 'false');
    const { id } = (await (await upload(body)).json()) as Job;
    const job = await jobs.ended(id);
    expect(job).toMatchObject({ status: 'failed', result: null });
    expect(job.error).toBe('Failed to read text from PDF');
    expect(await readdir(jobs.dir)).toEqual([]);
    const next = await start();
    expect((await jobs.ended(next.id)).status).toBe('done');
  });

  it('finishes a job whose starter’s account is gone: named in the history, out of their sight', async () => {
    jobs.tasks.hold();
    const { id } = await start();
    await ctx.database.authDatabase({}).delete({ model: 'user', where: [{ field: 'id', value: userId }] });
    jobs.tasks.release();
    expect((await jobs.ended(id)).status).toBe('done');
    const { entries } = await ctx.stores.audit.list({ entity: 'import' });
    expect(entries[0]).toMatchObject({ actorUserId: userId, actorLabel: 'staff@example.org' });
    expect((await get(`${JOBS}/${String(id)}`)).status).toBe(401);
  });

  describe('land outlines', () => {
    const FETCH = '/api/admin/data/sources/land-outlines/fetch';
    const CHECK = '/api/admin/data/sources/land-outlines/check';
    let answer: () => Promise<PublishedLandShapes>;
    let edited: number;

    beforeEach(async () => {
      answer = () => Promise.resolve(ALPHA);
      edited = 1;
      const refused = () => Promise.reject(new Error('not asked'));
      const sourceProbes: SourceProbes = {
        layerEdited: () => Promise.resolve(edited),
        groupFigures: refused,
        page: refused,
        file: refused,
      };
      const landOutlineSource = { fetch: () => answer() };
      ctx = authApp({}, { jobs: jobs.jobs, landOutlineSource, sourceProbes }, ctx.database);
      await ctx.stores.publicLands.upsertLands([
        { name: 'Alpha WMA', locationType: 'WMA', zones: [], counties: [], position: null },
      ]);
    });
    const begin = async (path: string): Promise<Job> => {
      const res = await ctx.request(path, { cookie, json: {} });
      expect(res.status).toBe(202);
      return (await res.json()) as Job;
    };

    it('fetches and matches them in a job, whose load staff then review', async () => {
      const { id } = await begin(FETCH);
      const { loadId, check } = resultOf(await jobs.ended(id), 'land-outlines');
      expect(check).toBeNull();
      expect(await ctx.stores.dataLoads.get(loadId ?? 0)).toMatchObject({
        sourceKey: 'land-outlines',
        status: 'staged',
      });
      expect(jobs.tasks.ran.map((t) => t.type)).toEqual(['outline-build']);
    });

    it('checks them in a job too, with the report of the check', async () => {
      const first = resultOf(await jobs.ended((await begin(CHECK)).id), 'land-outlines');
      expect(first.check?.sourceKey).toBe('land-outlines');
      expect(first.loadId).toBe(first.check?.staged.at(-1) ?? null);
      const again = resultOf(await jobs.ended((await begin(CHECK)).id), 'land-outlines');
      expect(again).toMatchObject({ loadId: null, check: { outcome: 'unchanged' } });
    });

    it('takes one fetch or check at a time, and fails with our own words only', async () => {
      let fail = (_: Error): void => undefined;
      answer = () =>
        new Promise((_, reject) => {
          fail = reject;
        });
      const { id } = await begin(FETCH);
      expect((await ctx.request(CHECK, { cookie, json: {} })).status).toBe(409);
      await vi.waitFor(async () => {
        expect((await ctx.stores.jobs.get(id))?.progress?.step).toBe('fetching');
      });
      fail(new Error('connect ECONNREFUSED 10.0.0.1 with key=secret'));
      expect(await jobs.ended(id)).toMatchObject({
        status: 'failed',
        error: 'Something went wrong on the server. Its log says what.',
      });
      answer = () => Promise.resolve(ALPHA);
      expect((await jobs.ended((await begin(FETCH)).id)).status).toBe('done');
    });
  });
});

const ALPHA: PublishedLandShapes = {
  outlines: [
    {
      source: {
        key: 'ga-dnr-wma',
        name: 'Hunting map',
        url: 'https://example.test/map',
        version: '2026-12-15',
        citation: null,
        fetched_at: '2026-12-15T08:00:00.000Z',
      },
      polygons: [
        {
          name: 'ALPHA WMA',
          geometry: {
            type: 'Polygon',
            coordinates: [
              [
                [-84.1, 33],
                [-84, 33],
                [-84, 33.1],
                [-84.1, 33.1],
                [-84.1, 33],
              ],
            ],
          },
        },
      ],
    },
  ],
  areas: [],
};
