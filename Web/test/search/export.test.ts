import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../src/api/client';
import { downloadExport } from '../../src/api/queries';

const server = setupServer();

beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' });
});
afterEach(() => {
  server.resetHandlers();
  vi.restoreAllMocks();
});
afterAll(() => {
  server.close();
});

describe('export download', () => {
  it('POSTs the search (location included) without paging, and saves the file', async () => {
    const bodies: unknown[] = [];
    server.use(
      http.post('*/api/hunts/export', async ({ request }) => {
        bodies.push(await request.json());
        return new HttpResponse('a,b\n', { headers: { 'Content-Type': 'text/csv' } });
      }),
    );
    URL.createObjectURL = vi.fn(() => 'blob:export');
    URL.revokeObjectURL = vi.fn();
    const saved: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      saved.push(`${this.download} ${this.href}`);
    });

    await downloadExport(
      { scope: 'public', season: ['2026'], animal: ['Bear'], lat: 33.75, lon: -84.39, limit: 25, offset: 50 },
      'csv',
    );

    expect(bodies).toEqual([
      { scope: 'public', season: ['2026'], animal: ['Bear'], lat: 33.75, lon: -84.39, format: 'csv' },
    ]);
    expect(saved).toEqual(['hunts.csv blob:export']);
  });

  it('throws the server’s message when the download is refused', async () => {
    server.use(
      http.post('*/api/hunts/export', () =>
        HttpResponse.json(
          { error: { code: 'RATE_LIMITED', message: 'Too many downloads in a short time.', requestId: 'r1' } },
          { status: 429 },
        ),
      ),
    );
    const error = await downloadExport({ scope: 'public', season: ['2026'] }, 'xlsx').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ code: 'RATE_LIMITED', message: 'Too many downloads in a short time.' });
  });
});
