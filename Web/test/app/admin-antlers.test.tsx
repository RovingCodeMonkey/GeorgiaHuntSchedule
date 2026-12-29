import type { AntlerClash, AntlersSeed, ClashAnswerInput } from '@ga-hunts/api/antlers';
import { ANTLERS_FORMAT } from '@ga-hunts/api/antlers';
import type { QueryClient } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { DataLoad, DataSourceSummary, LandAntlersDto, PublicLandDetail } from '../../src/admin/api';
import { App } from '../../src/app/App';
import { createQueryClient } from '../../src/app/providers';
import { createAppRouter } from '../../src/app/router';
import { adminReadHandlers, LAND, landAntlers } from '../msw/admin';
import { INVITE_CONFIG, meHandler, meUser } from '../msw/auth';

// jsdom has no WebGL.
vi.mock('../../src/pages/admin/lands/LandShapesMap', () => ({ default: () => <div>Shapes map</div> }));

const server = setupServer(meHandler({ config: INVITE_CONFIG, user: meUser() }), ...adminReadHandlers());

beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' });
});
afterEach(() => {
  server.resetHandlers();
});
afterAll(() => {
  server.close();
});

function renderAt(url: string): QueryClient {
  const queryClient = createQueryClient({ retry: false });
  render(<App router={createAppRouter(url)} queryClient={queryClient} />);
  return queryClient;
}

const SOURCE: DataSourceSummary = {
  key: 'antlers',
  name: 'Trophy antler records',
  description: 'Best scored bucks.',
  publisher: 'Georgia Outdoor News',
  ways: ['upload', 'form'],
  uploadExtensions: ['json', 'csv'],
  seedFiles: ['Seed file'],
  seasonal: false,
  seasonUnit: 'hunt-year',
  seasons: [],
  lastApplied: null,
  staged: 1,
  clash: { loadId: 9, open: 2 },
  lastChecked: null,
  badge: { kind: 'clash', label: '2 clashes', detail: 'Choose which scores to use' },
};

const clash = (landId: number, landName: string, listed: AntlerClash['listed']): AntlerClash => ({
  landId,
  landName,
  staff: {
    kind: 'estimate',
    score_eighths: 1076,
    non_typical: false,
    method: null,
    reason: 'Two 130-class bucks checked in',
    base: { kind: 'scored', score_eighths: 960, non_typical: false, method: null },
    updatedAt: '2026-12-22T15:00:00.000Z',
    updatedBy: 'staff@example.org',
  },
  listed,
});

const LOAD: DataLoad = {
  id: 9,
  sourceKey: 'antlers',
  seasonStartYear: null,
  origin: 'upload',
  status: 'staged',
  baseLoadId: 3,
  sourceUrl: null,
  fileName: null,
  fileSha256: null,
  inputSha256: 'a'.repeat(64),
  archiveKeys: [],
  counts: { added: 0, changed: 0, removed: 0, unchanged: 90 },
  errorCount: 0,
  warningCount: 0,
  createdAt: '2026-12-23T15:00:00.000Z',
  createdBy: 'u1',
  createdByLabel: 'staff@example.org',
  appliedAt: null,
  appliedByLabel: null,
  restoredFrom: null,
  openClashCount: 2,
  choices: {},
  preview: {
    counts: { added: 0, changed: 0, removed: 0, unchanged: 90 },
    changes: [],
    facts: [],
    notMatched: [],
    looseMatches: [],
    errors: [],
    warnings: [],
    clashes: [
      clash(1, 'Conasauga River WMA', { kind: 'scored', score_eighths: 1026, non_typical: false, method: 'Archery' }),
      clash(2, 'Paulks Pasture WMA', null),
    ],
  },
};

/** Serves the load and keeps the answers it is sent, as the API does. */
function serveLoad(): { current: () => DataLoad; set: (load: DataLoad) => void } {
  let load = LOAD;
  server.use(
    http.get('*/api/admin/data/sources', () => HttpResponse.json([SOURCE])),
    http.get('*/api/admin/data/loads/9', () => HttpResponse.json(load)),
    http.put('*/api/admin/data/loads/9/choices', async ({ request }) => {
      const { choices } = (await request.json()) as { choices: Record<string, ClashAnswerInput> };
      const answers = Object.fromEntries(
        Object.entries(choices).map(([id, answer]) => [id, { ...answer, answered_by: 'staff@example.org' }]),
      );
      load = { ...load, choices: { ...load.choices, ...answers } };
      return HttpResponse.json(load);
    }),
  );
  return {
    current: () => load,
    set: (next) => {
      load = next;
    },
  };
}

describe('a trophy list that clashes with staff’s scores', () => {
  it('is announced on the Overview and leads to the choice', async () => {
    serveLoad();
    server.use(
      http.get('*/api/admin/overview', () =>
        HttpResponse.json({ seasons: [], publicLands: { total: 1, withoutLocation: 0 }, latestImport: null }),
      ),
    );
    const user = userEvent.setup();
    renderAt('/admin');
    expect(await screen.findByText('2 areas clash with scores staff set')).toBeInTheDocument();
    await user.click(screen.getByRole('link', { name: 'Choose which scores to use' }));
    expect(await screen.findByRole('heading', { name: 'Choose a score (2)' })).toBeInTheDocument();
  });

  it('keeps Apply off until every clash has an answer', async () => {
    const load = serveLoad();
    const user = userEvent.setup();
    renderAt('/admin/data/loads/9');
    const first = await screen.findByRole('radiogroup', { name: 'Conasauga River WMA' });
    expect(screen.getAllByText('The list said 120″, scored when staff changed it')).toHaveLength(2);
    expect(within(first).getByText(/Two 130-class bucks checked in \(staff@example.org/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Apply' })).toBeDisabled();
    expect(screen.getByText('2 still to choose')).toBeInTheDocument();

    await user.click(within(first).getByRole('radio', { name: /Use the new list’s: 128 2\/8″, scored, archery/ }));
    expect(await screen.findByText('1 still to choose')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Apply' })).toBeDisabled();

    const second = screen.getByRole('radiogroup', { name: 'Paulks Pasture WMA' });
    expect(within(second).getByRole('radio', { name: /no score/ })).not.toBeChecked();
    await user.click(within(second).getByRole('radio', { name: /Keep staff’s/ }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Apply' })).toBeEnabled();
    });
    expect(load.current().choices).toMatchObject({ 1: { choice: 'list' }, 2: { choice: 'staff' } });

    await user.click(screen.getByRole('button', { name: 'Keep all staff scores' }));
    await waitFor(() => {
      expect(load.current().choices).toMatchObject({ 1: { choice: 'staff' }, 2: { choice: 'staff' } });
    });
    expect(within(first).getByRole('radio', { name: /Keep staff’s/ })).toBeChecked();
  });

  it('asks again when staff’s score moved after the choice', async () => {
    const load = serveLoad();
    server.use(
      http.post('*/api/admin/data/loads/9/apply', () => {
        const clashes = (load.current().preview.clashes ?? []).map((c) =>
          c.landId === 1 ? { ...c, staff: { ...c.staff, updatedAt: '2026-12-23T16:00:00.000Z' } } : c,
        );
        load.set({ ...load.current(), preview: { ...load.current().preview, clashes } });
        return HttpResponse.json(
          { error: { code: 'CONFLICT', message: '1 clash needs an answer', requestId: 'r' } },
          { status: 409 },
        );
      }),
    );
    const user = userEvent.setup();
    renderAt('/admin/data/loads/9');
    await user.click(await screen.findByRole('button', { name: 'Use all new scores' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Apply' })).toBeEnabled();
    });
    await user.click(screen.getByRole('button', { name: 'Apply' }));
    expect(await screen.findByText('Staff’s scores changed since this preview')).toBeInTheDocument();
    expect(screen.getByText('1 still to choose')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Apply' })).toBeDisabled();
  });
});

describe('with another of the staff signed in here since', () => {
  it('sends an answer that waited for the one before it to nobody else', async () => {
    serveLoad();
    const next = { config: INVITE_CONFIG, user: meUser({ id: 'next', name: 'Next Staff' }) };
    const sent: unknown[] = [];
    let answer = (): void => undefined;
    server.use(
      http.put('*/api/admin/data/loads/9/choices', async ({ request }) => {
        sent.push(await request.json());
        await new Promise<void>((done) => {
          answer = done;
        });
        return HttpResponse.json(LOAD);
      }),
    );
    const user = userEvent.setup();
    const queryClient = renderAt('/admin/data/loads/9');
    const first = await screen.findByRole('radiogroup', { name: 'Conasauga River WMA' });
    await user.click(within(first).getByRole('radio', { name: /Use the new list’s/ }));
    await user.click(
      within(screen.getByRole('radiogroup', { name: 'Paulks Pasture WMA' })).getByRole('radio', {
        name: /Keep staff’s/,
      }),
    );
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    server.use(meHandler(next));
    act(() => {
      queryClient.setQueryData(['me'], next);
    });
    answer();
    await act(() => new Promise((done) => setTimeout(done, 100)));
    expect(sent).toHaveLength(1);
  });
});

describe('a load someone else settled', () => {
  it('says the answer was not saved', async () => {
    const load = serveLoad();
    server.use(
      http.put('*/api/admin/data/loads/9/choices', () => {
        load.set({ ...load.current(), status: 'applied' });
        return HttpResponse.json(
          { error: { code: 'CONFLICT', message: 'This load was already applied', requestId: 'r' } },
          { status: 409 },
        );
      }),
    );
    const user = userEvent.setup();
    renderAt('/admin/data/loads/9');
    await user.click(await screen.findByRole('button', { name: 'Keep all staff scores' }));
    expect(await screen.findByText('This load was already applied')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Apply' })).not.toBeInTheDocument();
  });
});

describe('the trophy list’s form', () => {
  it('starts from the list in use and stages the whole list', async () => {
    const input: AntlersSeed = {
      format: ANTLERS_FORMAT,
      source: { name: 'Georgia Outdoor News', url: null },
      areas: [{ name: 'Ocmulgee WMA', score_eighths: 1300, non_typical: true, method: 'Firearms', estimate: false }],
      counties: [{ county: 'Jasper', score_eighths: 1504, non_typical: false, method: null }],
    };
    const sent: unknown[] = [];
    serveLoad();
    server.use(
      http.get('*/api/admin/data/sources/antlers/current', () => HttpResponse.json({ input })),
      http.post('*/api/admin/data/sources/antlers/form', async ({ request }) => {
        sent.push(await request.json());
        return HttpResponse.json(LOAD, { status: 201 });
      }),
    );
    const user = userEvent.setup();
    renderAt('/admin/data/antlers/edit');
    const score = await screen.findByRole('textbox', { name: 'Ocmulgee WMA: score' });
    expect(score).toHaveValue('162 4/8*');
    const preview = screen.getByRole('button', { name: 'Preview changes' });
    expect(preview).toBeDisabled();
    await user.clear(score);
    await user.type(score, '17x');
    expect(screen.getByText('Type it like 162 4/8')).toBeInTheDocument();
    expect(preview).toBeDisabled();
    await user.clear(score);
    await user.type(score, '170 1/8{Enter}'); // Enter doesn't send the list
    expect(sent).toEqual([]);
    await user.type(screen.getByRole('combobox', { name: 'Add an area' }), 'Allatoona WMA');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    await user.type(screen.getByRole('textbox', { name: 'Allatoona WMA: score' }), '~120');
    expect(screen.getByText('Changed: 2 areas')).toBeInTheDocument();
    await user.click(preview);
    expect(await screen.findByRole('heading', { name: 'Choose a score (2)' })).toBeInTheDocument();
    expect(sent).toEqual([
      {
        season: null,
        input: {
          ...input,
          areas: [
            {
              name: 'Allatoona WMA',
              lands: ['Allatoona WMA'],
              score_eighths: 960,
              non_typical: false,
              method: null,
              estimate: true,
            },
            { ...input.areas[0], score_eighths: 1361, non_typical: false },
          ],
        },
      },
    ]);
  });
});

describe('a public land’s trophy antlers', () => {
  it('sets staff’s score with a reason, shows its effect, and goes back to the list’s', async () => {
    const user = userEvent.setup();
    let land: PublicLandDetail = LAND;
    const listed = {
      landId: 3,
      sourceName: 'Allatoona',
      kind: 'scored' as const,
      score_eighths: 1000,
      non_typical: false,
      method: null,
    };
    const base = landAntlers({ listed, calculated: null, effective: { ...listed, source: 'list' } });
    let antlers: LandAntlersDto = base;
    const sent: unknown[] = [];
    server.use(
      http.get('*/api/admin/public-lands/3', () => HttpResponse.json(land)),
      http.get('*/api/admin/public-lands/3/geometries', () =>
        HttpResponse.json({ type: 'FeatureCollection', features: [] }),
      ),
      http.get('*/api/admin/public-lands/3/antlers', () => HttpResponse.json(antlers)),
      http.put('*/api/admin/public-lands/3/antlers', async ({ request }) => {
        sent.push(await request.json());
        land = { ...land, version: 2 };
        const staff = { kind: 'scored' as const, score_eighths: 1244, non_typical: false, method: null };
        antlers = {
          ...base,
          version: 2,
          staff: {
            ...staff,
            reason: 'Seen the sheet',
            base: listed,
            updatedAt: '2026-12-23T15:00:00.000Z',
            updatedBy: 'staff@example.org',
          },
          effective: { ...staff, source: 'staff' },
        };
        return HttpResponse.json(antlers);
      }),
      http.delete('*/api/admin/public-lands/3/antlers', ({ request }) => {
        sent.push(`delete v${new URL(request.url).searchParams.get('version') ?? ''}`);
        land = { ...land, version: 3 };
        antlers = { ...base, version: 3 };
        return HttpResponse.json(antlers);
      }),
    );
    renderAt('/admin/public-lands/3');
    const section = await screen.findByRole('region', { name: 'Trophy antlers' });
    expect(await within(section).findByText('125″, scored')).toBeInTheDocument();
    await user.click(within(section).getByRole('button', { name: 'Set a score…' }));
    const inches = within(section).getByRole('textbox', { name: /^Score \(inches\)/ });
    await user.clear(inches);
    await user.type(inches, '155');
    expect(within(section).getByText('Effect: from 4th to 2nd of the 5 areas with a score.')).toBeInTheDocument();
    await user.click(within(section).getByRole('button', { name: 'Save score' }));
    expect(await within(section).findByText('Say why, for the next person')).toBeInTheDocument();
    await user.type(within(section).getByRole('textbox', { name: /^Why/ }), 'Seen the sheet');
    await user.click(within(section).getByRole('button', { name: 'Save score' }));
    expect(await screen.findByText('Set by staff@example.org on Dec 23, 2026')).toBeInTheDocument();
    expect(sent).toEqual([
      {
        version: 1,
        kind: 'scored',
        score_eighths: 1240,
        non_typical: false,
        method: null,
        reason: 'Seen the sheet',
      },
    ]);

    await user.click(screen.getByRole('button', { name: 'Use the list’s score' }));
    const dialog = await screen.findByRole('dialog', { name: 'Use the list’s score?' });
    await user.click(within(dialog).getByRole('button', { name: 'Use the list’s score' }));
    await waitFor(() => {
      expect(sent[1]).toBe('delete v2');
    });
    expect(await screen.findByRole('button', { name: 'Set a score…' })).toBeInTheDocument();
  });
});
