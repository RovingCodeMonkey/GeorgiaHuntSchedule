import { QueryClient } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { FilterOptions } from '../../src/api/client';
import { MyFreeDatesPanel } from '../../src/components/calendar/MyFreeDatesPanel';
import { SettingsMenu } from '../../src/components/layout/SettingsMenu';
import { AssistantGuidePage } from '../../src/pages/AssistantGuidePage';
import { huntMark, INVITE_CONFIG, meUser } from '../msw/auth';
import { animalGroupsOf } from '../msw/hunts';
import { QUICK_FILTERS } from '../msw/quickFilters';
import { IN_SEASON } from '../msw/season';
import { InRouter } from '../router';

const ASSISTANT_URL = 'https://huntgeorgia.rovingcodemonkey.io/mcp';

const filtersOf = (assistantUrl: string | null): FilterOptions => ({
  seasons: [2026],
  locationTypes: ['WMA'],
  locationNames: ['Allatoona WMA'],
  animals: ['Deer', 'Turkey'],
  weaponTypes: ['Archery', 'Firearms'],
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
  animalGroups: animalGroupsOf(['Deer', 'Turkey']),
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

describe('AssistantGuidePage', () => {
  it('renders one h1, labelled groups, Add to Claude install link, and tabs', async () => {
    server.use(http.get('*/api/hunts/filters', () => HttpResponse.json(filtersOf(ASSISTANT_URL))));
    const user = userEvent.setup();
    render(
      <InRouter>
        <AssistantGuidePage />
      </InRouter>,
    );

    const heading = await screen.findByRole('heading', { level: 1, name: 'Plan your season with an AI assistant' });
    expect(heading).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(await screen.findByRole('heading', { name: '1. Connect it once' })).toBeInTheDocument();

    const groups = [...document.querySelectorAll('[role="group"]')];
    expect(groups.length).toBeGreaterThanOrEqual(6);
    for (const group of groups) {
      expect(group, group.outerHTML.slice(0, 120)).toHaveAccessibleName();
    }

    // Add to Claude install link decodes cleanly to our name and endpoint.
    const installLink = screen.getByRole('link', { name: 'Add to Claude' });
    const parsed = new URL(installLink.getAttribute('href') ?? '');
    expect(`${parsed.origin}${parsed.pathname}`).toBe('https://claude.ai/customize/connectors');
    expect(parsed.searchParams.get('connectorName')).toBe('Georgia Hunting Seasons');
    expect(parsed.searchParams.get('connectorUrl')).toBe(ASSISTANT_URL);

    expect(
      screen.getByText(/If you link your account, you can press Approve in the chat instead\./),
    ).toBeInTheDocument();
    expect(screen.getByText(/It sees My hunts only if you link your account\./)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'privacy page' })).toHaveAttribute('href', '/privacy');

    // Switch to ChatGPT and Other tabs.
    await user.click(screen.getByText('ChatGPT'));
    expect(await screen.findByText(/ChatGPT limits this by plan/)).toBeInTheDocument();
    expect(screen.getByText(ASSISTANT_URL)).toBeInTheDocument();
    await user.click(screen.getByText('Other'));
    expect(await screen.findByText(/remote MCP server/)).toBeInTheDocument();
  });

  it('updates prompt, clears preset on edit, keeps town out of URL, and announces copy', async () => {
    server.use(http.get('*/api/hunts/filters', () => HttpResponse.json(filtersOf(ASSISTANT_URL))));
    const beforeHref = window.location.href;
    const user = userEvent.setup();
    render(
      <InRouter>
        <AssistantGuidePage />
      </InRouter>,
    );

    expect(await screen.findByRole('button', { name: 'Peak rut and bonus' })).toHaveAttribute('aria-pressed', 'true');
    // Pick Turkey -> hides Peak rut & Success rate and clears preset.
    await user.click(screen.getByText('Turkey'));
    expect(screen.getByRole('button', { name: 'Peak rut and bonus' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.queryByRole('button', { name: /Peak rut$/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Success rate$/ })).toBeNull();

    // Pick 60 miles and type a town -> stays out of URL.
    await user.click(screen.getByText('60 miles'));
    const townInput = await screen.findByRole('textbox', { name: 'Town you leave from' });
    await user.type(townInput, 'Athens');
    expect(window.location.href).toBe(beforeHref);
    expect(window.location.href).not.toContain('Athens');

    await user.click(screen.getByRole('button', { name: 'Copy prompt' }));
    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent('Prompt copied');
    });
    const copied = await navigator.clipboard.readText();
    expect(copied).toContain('spring turkey hunt plan');
    expect(copied).toContain('Stay within 60 miles of Athens.');
    expect(copied).toContain('show me the plan before you save anything.');
  });

  it('selects prompt and shows alert when copying fails', async () => {
    server.use(http.get('*/api/hunts/filters', () => HttpResponse.json(filtersOf(ASSISTANT_URL))));
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('refused'));
    const user = userEvent.setup();
    render(
      <InRouter>
        <AssistantGuidePage />
      </InRouter>,
    );

    await user.click(await screen.findByRole('button', { name: 'Copy prompt' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("couldn't be copied");
    expect(window.getSelection()?.toString()).toContain('Use Georgia Hunting Seasons');
  });

  it('opens Claude with a real link, which no browser blocks, and copies the prompt', async () => {
    server.use(http.get('*/api/hunts/filters', () => HttpResponse.json(filtersOf(ASSISTANT_URL))));
    const user = userEvent.setup();
    render(
      <InRouter>
        <AssistantGuidePage />
      </InRouter>,
    );
    const link = await screen.findByRole('link', { name: 'Copy and open Claude' });
    expect(link).toHaveAttribute('href', expect.stringMatching(/^https:\/\/claude\.ai\//));
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    await user.click(link);
    expect(await navigator.clipboard.readText()).toContain('Use Georgia Hunting Seasons');
  });

  it('offers to try again when the site doesn’t answer, instead of the spreadsheet guide', async () => {
    let answers = false;
    server.use(
      http.get('*/api/hunts/filters', () =>
        answers
          ? HttpResponse.json(filtersOf(ASSISTANT_URL))
          : HttpResponse.json({ error: { code: 'INTERNAL', message: 'Boom' } }, { status: 500 }),
      ),
    );
    const user = userEvent.setup();
    render(
      <InRouter>
        <AssistantGuidePage />
      </InRouter>,
    );
    const again = await screen.findByRole('button', { name: 'Try again' });
    expect(screen.queryByRole('heading', { name: 'Use a spreadsheet with any assistant' })).toBeNull();
    answers = true;
    await user.click(again);
    expect(await screen.findByRole('heading', { name: '1. Connect it once' })).toBeInTheDocument();
  });

  it('shows only the spreadsheet route when assistantUrl is null', async () => {
    server.use(http.get('*/api/hunts/filters', () => HttpResponse.json(filtersOf(null))));
    render(
      <InRouter>
        <AssistantGuidePage />
      </InRouter>,
    );

    expect(await screen.findByRole('heading', { name: 'Use a spreadsheet with any assistant' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Add to Claude' })).toBeNull();
    expect(screen.queryByText(ASSISTANT_URL)).toBeNull();
  });

  it('pre-fills Set dates from signed-in unbooked free days', async () => {
    const futureYear = new Date().getFullYear() + 1;
    const saved = [{ from: `${String(futureYear)}-01-10`, to: `${String(futureYear)}-01-15` }];
    const going = huntMark({
      hunt_id: 42,
      status: 'going',
      season_start_year: 2026,
      days: [{ from: `${String(futureYear)}-01-12`, to: `${String(futureYear)}-01-13` }],
    });
    server.use(
      http.get('*/api/hunts/filters', () =>
        HttpResponse.json({
          ...filtersOf(ASSISTANT_URL),
          seasons: [futureYear - 1],
        }),
      ),
      http.get('*/api/me/free-days', () => HttpResponse.json({ days: saved })),
      http.get('*/api/me/marks', () =>
        HttpResponse.json({
          marks: [{ ...going, season_start_year: futureYear - 1 }],
        }),
      ),
    );
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <InRouter me={{ config: INVITE_CONFIG, user: meUser() }} queryClient={queryClient}>
        <AssistantGuidePage />
      </InRouter>,
    );

    const datesInput = await screen.findByRole('textbox', { name: 'Your dates' });
    await waitFor(() => {
      expect(datesInput).toHaveValue('Jan 10–11, 14–15');
    });
    expect(window.location.search).toBe('');
  });
});

describe('guide entry points when assistantUrl is null', () => {
  it('hides the guide link in SettingsMenu and MyFreeDatesPanel', async () => {
    server.use(http.get('*/api/hunts/filters', () => HttpResponse.json(filtersOf(null))));
    const user = userEvent.setup();
    render(
      <InRouter>
        <SettingsMenu />
        <MyFreeDatesPanel
          search={{}}
          update={vi.fn()}
          today="2026-12-24"
          sets={[{ from: '2026-12-29', to: '2027-01-03' }]}
          counts={new Map([['2026-12-29|2027-01-03', 10]])}
          freeDays={6}
          bookedDays={0}
          costs={[]}
          onPickDays={vi.fn()}
          animals={['Deer']}
          groups={[]}
          hasLocation={false}
          landNames={new Map()}
          onClearFilters={vi.fn()}
          onOpen={vi.fn()}
        />
      </InRouter>,
    );

    await user.click(await screen.findByRole('button', { name: 'Share and settings' }));
    expect(screen.queryByRole('menuitem', { name: 'Plan with an AI assistant' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Plan these days with an AI assistant' })).toBeNull();
  });
});
