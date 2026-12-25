import type { MeUser } from '@ga-hunts/api/rpc';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from 'vitest';
import type { FilterOptions } from '../../src/api/client';
import { App } from '../../src/app/App';
import { createQueryClient } from '../../src/app/providers';
import { createAppRouter } from '../../src/app/router';
import { resetSavedSearchVisit } from '../../src/search/useSavedSearch';
import { useUiStore } from '../../src/state/ui';
import { forgetCounter } from '../../src/stats/count';
import { resetCounts } from '../../src/stats/track';
import { accountHandlers, friendMarksHandler, INVITE_CONFIG, meHandler, meUser } from '../msw/auth';
import { calendarMonthsHandler } from '../msw/calendar';
import { animalGroupsOf, huntPage } from '../msw/hunts';
import { QUICK_FILTERS, quickFiltersHandler } from '../msw/quickFilters';
import { IN_SEASON } from '../msw/season';

const COUNTER = 'https://stats.example.org';
const options: FilterOptions = {
  seasons: [2025, 2026],
  locationTypes: ['WMA'],
  locationNames: ['Allatoona WMA'],
  animals: ['Bear', 'Deer'],
  weaponTypes: ['Archery', 'Firearms'],
  specifications: [],
  dateRange: { min: '2026-08-15', max: '2027-06-30' },
  weaponOrder: ['Archery', 'Firearms'],
  recommendAnimals: ['Deer', 'Bear'],
  trophyAnimals: ['Deer'],
  landChanges: [],
  statsUrl: COUNTER,
  assistantUrl: null,
  contactEmail: null,
  ...IN_SEASON,
  quickFilters: QUICK_FILTERS,
  publicLands: [{ id: 1, name: 'Allatoona WMA' }],
  animalGroups: animalGroupsOf(['Bear', 'Deer']),
};

const server = setupServer(
  meHandler(),
  quickFiltersHandler(),
  http.get('*/api/hunts/filters', () => HttpResponse.json(options)),
  http.post('*/api/hunts/search', () => HttpResponse.json(huntPage([], { limit: 25 }))),
  http.post('*/api/hunts/locations/search', () =>
    HttpResponse.json({ type: 'FeatureCollection', features: [], unmapped: 0 }),
  ),
  calendarMonthsHandler([]),
);

let sent: string[] = [];
const paths = (): (string | null)[] => sent.map((url) => new URL(url).searchParams.get('p'));

beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' });
});
beforeEach(() => {
  sent = [];
  forgetCounter();
  resetCounts();
  resetSavedSearchVisit();
  Object.defineProperty(navigator, 'sendBeacon', {
    value: (url: string) => sent.push(url) > 0,
    configurable: true,
  });
});
afterEach(() => {
  cleanup();
  server.resetHandlers();
  forgetCounter();
  resetCounts();
  useUiStore.setState({ notCounted: false });
  localStorage.removeItem('ga-hunts-ui');
  Reflect.deleteProperty(navigator, 'sendBeacon');
});
afterAll(() => {
  server.close();
});

function open(address: string): void {
  render(<App router={createAppRouter(address)} queryClient={createQueryClient({ retry: false })} />);
}

function signIn(user: Partial<MeUser>): void {
  const me = meUser(user);
  server.use(meHandler({ config: INVITE_CONFIG, user: me }), ...accountHandlers(me), friendMarksHandler());
}

it('counts a shared link as its page alone: none of its filters, nor where it is near', async () => {
  open('/hunt/georgia?animal=Deer&weapon=Archery&location_name=Allatoona%20WMA&near=34.1,-84.2&when=any&view=list');
  await waitFor(() => {
    expect(paths()).toEqual(['/hunt/georgia']);
  });
  expect(sent).toEqual([`${COUNTER}/count?p=%2Fhunt%2Fgeorgia`]);
});

it('counts what the user then picks, once', async () => {
  const user = userEvent.setup();
  open('/hunt/georgia?view=list&when=any');
  const deer = await screen.findByRole('button', { name: 'Deer', pressed: false });
  await user.click(deer);
  await user.click(await screen.findByRole('button', { name: 'Deer', pressed: true }));
  await user.click(await screen.findByRole('button', { name: 'Deer', pressed: false }));
  await user.click(screen.getByRole('radio', { name: 'Calendar' }));
  await waitFor(() => {
    expect(paths()).toEqual(['/hunt/georgia', 'Quick filter: Deer', 'Animal: Deer', 'View: Calendar']);
  });
});

it('lets staff leave their device out, and offers it to no one else', async () => {
  const user = userEvent.setup();
  signIn({ staff: true });
  open('/hunt/georgia?view=list&when=any');
  await waitFor(() => {
    expect(paths()).toEqual(['/hunt/georgia']);
  });
  await user.click(await screen.findByRole('button', { name: 'Share and settings' }));
  await user.click(await screen.findByRole('switch', { name: 'Don’t count this device', hidden: true }));
  expect(useUiStore.getState().notCounted).toBe(true);
  await user.click(await screen.findByRole('button', { name: 'Deer', pressed: false }));
  await screen.findByRole('button', { name: 'Deer', pressed: true });
  expect(paths()).toEqual(['/hunt/georgia']);

  cleanup();
  signIn({ staff: false });
  open('/hunt/georgia?view=list&when=any');
  await user.click(await screen.findByRole('button', { name: 'Share and settings' }));
  await screen.findByText('Appearance');
  expect(screen.queryByRole('switch', { name: 'Don’t count this device', hidden: true })).toBeNull();
});
