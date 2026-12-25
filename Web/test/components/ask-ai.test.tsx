import { screen, render, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { FilterOptions } from '../../src/api/client';
import AskAiPanel from '../../src/components/results/AskAiPanel';
import { DEFAULT_SHOW_MARKS } from '../../src/marks/marks';
import type { ApiSearchBody } from '../../src/search/request';
import { animalGroupsOf } from '../msw/hunts';
import { QUICK_FILTERS } from '../msw/quickFilters';
import { IN_SEASON } from '../msw/season';
import { InRouter } from '../router';

const filtersOf = (assistantUrl: string | null): FilterOptions => ({
  seasons: [2026],
  locationTypes: ['WMA'],
  locationNames: ['Allatoona WMA'],
  animals: ['Deer'],
  weaponTypes: ['Archery'],
  specifications: [],
  dateRange: { min: '2026-08-15', max: '2027-06-30' },
  weaponOrder: ['Archery', 'Primitive Weapons', 'Firearms'],
  recommendAnimals: ['Deer'],
  trophyAnimals: ['Deer'],
  landChanges: [],
  statsUrl: null,
  assistantUrl,
  contactEmail: null,
  ...IN_SEASON,
  quickFilters: QUICK_FILTERS,
  publicLands: [{ id: 1, name: 'Allatoona WMA' }],
  animalGroups: animalGroupsOf(['Deer']),
});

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

const BODY: ApiSearchBody = { scope: 'public', season: ['2026'], animal: ['Deer'], limit: 25, offset: 0 };

const panel = (hunts = 141, body = BODY) => (
  <InRouter>
    <AskAiPanel
      search={{ animal: ['Deer'], when: 'any' }}
      body={body}
      facts={{
        hunts,
        season: 2026,
        dates: {},
        landNames: new Map(),
        groups: [],
        marks: DEFAULT_SHOW_MARKS,
      }}
      onClose={vi.fn()}
    />
  </InRouter>
);

describe('Ask an AI about these hunts', () => {
  it('downloads the hunts and copies the prompt, saying both aloud', async () => {
    const formats: unknown[] = [];
    server.use(
      http.get('*/api/hunts/filters', () => HttpResponse.json(filtersOf(null))),
      http.post('*/api/hunts/export', async ({ request }) => {
        formats.push(((await request.json()) as { format: string }).format);
        return new HttpResponse('a,b\n');
      }),
    );
    URL.createObjectURL = vi.fn(() => 'blob:export');
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    const user = userEvent.setup();
    render(panel());

    expect(await screen.findByRole('heading', { name: 'Ask an AI about these hunts' })).toBeInTheDocument();
    // There is no connection yet, so it isn't asked about.
    expect(screen.queryByText(/connected/)).toBeNull();
    expect(screen.queryByText(/Narrow the search/)).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Download spreadsheet' }));
    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent('Hunts downloaded');
    });
    expect(formats).toEqual(['csv']);
    await user.click(screen.getByRole('button', { name: 'Copy prompt' }));
    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent('Prompt copied');
    });
    expect(await navigator.clipboard.readText()).toMatch(/^The attached file .* lists 141 public land deer hunts/);
  });

  it('selects the prompt when copying fails', async () => {
    server.use(http.get('*/api/hunts/filters', () => HttpResponse.json(filtersOf(null))));
    const user = userEvent.setup();
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('refused'));
    render(panel());
    await user.click(await screen.findByRole('button', { name: 'Copy prompt' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("couldn't be copied");
    expect(window.getSelection()?.toString()).toMatch(/^The attached file/);
  });

  it('suggests a narrower search over 500 hunts, and says what the file tells about a location', async () => {
    server.use(http.get('*/api/hunts/filters', () => HttpResponse.json(filtersOf(null))));
    render(panel(501, { ...BODY, lat: 33.75, lon: -84.39 }));
    expect(await screen.findByText(/501 hunts is a lot for an assistant/)).toBeInTheDocument();
    expect(screen.getByText(/Your location isn't in the prompt or the file/)).toBeInTheDocument();
    expect(document.body.textContent).not.toContain('33.75');
  });

  it('offers the connected toggle and guide link when assistants are on', async () => {
    server.use(
      http.get('*/api/hunts/filters', () =>
        HttpResponse.json(filtersOf('https://huntgeorgia.rovingcodemonkey.io/mcp')),
      ),
    );
    const user = userEvent.setup();
    render(panel(141, { ...BODY, lat: 33.75, lon: -84.39 }));

    expect(await screen.findByText('Is your assistant connected to this site?')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'How to plan with an AI assistant' })).toBeInTheDocument();
    // Connected mode is default and omits file counts and download steps.
    expect(screen.queryByRole('button', { name: 'Download spreadsheet' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Copy prompt' }));
    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent('Prompt copied');
    });
    expect(await navigator.clipboard.readText()).toMatch(
      /^Use Georgia Hunting Seasons to look at public land deer hunts/,
    );
    expect(await navigator.clipboard.readText()).not.toContain('33.75');

    // Switching to spreadsheet mode shows download steps again.
    await user.click(screen.getByText('No, or not sure'));
    expect(await screen.findByRole('button', { name: 'Download spreadsheet' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Copy prompt' }));
    expect(await navigator.clipboard.readText()).toMatch(/^The attached file from Georgia Hunting Seasons lists 141/);
  });
});
