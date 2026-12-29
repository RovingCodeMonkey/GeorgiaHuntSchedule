import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { HuntDto } from '../../src/api/client';
import { HuntCard } from '../../src/components/results/HuntCard';
import { InRouter } from '../router';

const hunt = (overrides: Partial<HuntDto> = {}): HuntDto => ({
  id: 1,
  season_start_year: 2026,
  import_id: 1,
  public_land_id: 7,
  location_type: 'WMA',
  location_name: 'Berry College WMA',
  counties: ['Floyd'],
  animal: 'Deer',
  weapon_type: 'Firearms',
  start_date: '2026-10-28',
  end_date: '2026-10-31',
  specifications: ['Quota'],
  specifications_text: 'Quota',
  bag_limit_notes: '',
  source_page: 40,
  source_text: 'Oct. 28-31',
  distance_miles: null,
  last_season: null,
  last_hunters: null,
  last_harvest: null,
  last_success: null,
  avg_success: null,
  avg_seasons: null,
  avg_first_season: null,
  rut: null,
  notices: [],
  nearby_harvest: null,
  acorns: null,
  hog_rule: null,
  has_excerpt: false,
  corps: null,
  land_change: null,
  land_map: null,
  antlers: null,
  buck_history: null,
  ...overrides,
});

describe('HuntCard "Show on map" (Both view)', () => {
  it('shows the land on the map from a click on the card or its link', async () => {
    const onShowOnMap = vi.fn();
    const user = userEvent.setup();
    render(
      <InRouter>
        <HuntCard hunt={hunt()} onShowOnMap={onShowOnMap} />
      </InRouter>,
    );

    const areaTitleLink = await screen.findByRole('link', { name: 'Berry College WMA' });
    expect(areaTitleLink).toHaveAttribute('href', '/hunt/georgia/area/7-berry-college-wma?season=2026');

    await user.click(screen.getByText('Deer · Firearms'));
    expect(onShowOnMap).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'Show on map' }));
    expect(onShowOnMap).toHaveBeenCalledTimes(2);
  });

  it("leaves the map alone on the card's own controls and in a popover it opened", async () => {
    const onShowOnMap = vi.fn();
    const user = userEvent.setup();
    render(
      <InRouter>
        <HuntCard hunt={hunt({ notices: [{ kind: 'cwd', counties: ['Floyd'] }] })} onShowOnMap={onShowOnMap} />
      </InRouter>,
    );

    await user.click(await screen.findByRole('button', { name: 'Details' }));
    await user.click(screen.getByRole('button', { name: /^CWD area/ }));
    // The popover renders in a portal, outside the card, though React passes its clicks up to it.
    const dialog = await screen.findByRole('dialog', { hidden: true });
    await user.click(dialog);
    await user.click(screen.getByRole('link', { name: 'Area page' }));
    expect(onShowOnMap).not.toHaveBeenCalled();
  });

  it('offers nothing without a map beside the cards', async () => {
    render(
      <InRouter>
        <HuntCard hunt={hunt()} />
      </InRouter>,
    );
    expect(await screen.findByText('Berry College WMA')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Show on map' })).not.toBeInTheDocument();
  });
});

describe('HuntCard map links (Google Maps and onX)', () => {
  const land_map = { lat: 34.29, lon: -85.21, bounds: [-85.3, 34.25, -85.15, 34.35] as const };

  it('links to directions and to onX in new tabs when the hunt has a map target', async () => {
    render(
      <InRouter>
        <HuntCard hunt={hunt({ land_map })} />
      </InRouter>,
    );
    const google = await screen.findByRole('link', { name: 'Directions in Google Maps' });
    expect(google).toHaveAttribute('href', 'https://www.google.com/maps/dir/?api=1&destination=34.29000,-85.21000');
    const onx = screen.getByRole('link', { name: 'Open in onX Hunt' });
    expect(onx.getAttribute('href')).toMatch(
      /^https:\/\/webmap\.onxmaps\.com\/hunt\/map\/query\/34\.300000,-85\.225000,\d+\.\d{2}\/overview$/,
    );
    for (const link of [google, onx]) {
      expect(link).toHaveAttribute('target', '_blank');
      expect(link).toHaveAttribute('rel', 'noreferrer');
    }
  });

  it('offers neither link without a target', async () => {
    render(
      <InRouter>
        <HuntCard hunt={hunt()} />
      </InRouter>,
    );
    expect(await screen.findByText('Berry College WMA')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Directions in Google Maps' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Open in onX Hunt' })).not.toBeInTheDocument();
  });

  it('keeps the links on the area page’s own cards', async () => {
    render(
      <InRouter>
        <HuntCard hunt={hunt({ land_map })} areaLink={false} />
      </InRouter>,
    );
    expect(await screen.findByRole('link', { name: 'Directions in Google Maps' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open in onX Hunt' })).toBeInTheDocument();
  });

  it('does not also show the land on the map when either link is clicked', async () => {
    const onShowOnMap = vi.fn();
    render(
      <InRouter>
        <HuntCard hunt={hunt({ land_map })} onShowOnMap={onShowOnMap} />
      </InRouter>,
    );
    // fireEvent, not userEvent: a real click would try to open the outside page in jsdom.
    fireEvent.click(await screen.findByRole('link', { name: 'Directions in Google Maps' }));
    fireEvent.click(screen.getByRole('link', { name: 'Open in onX Hunt' }));
    expect(onShowOnMap).not.toHaveBeenCalled();
  });
});

describe('HuntCard feral hog rule', () => {
  it('names the seasons a rule-made hog hunt follows, and lists them in Details', async () => {
    const user = userEvent.setup();
    render(
      <InRouter>
        <HuntCard
          hunt={hunt({
            animal: 'Feral Hog',
            weapon_type: 'Archery',
            specifications: [],
            specifications_text: '',
            start_date: '2026-09-12',
            end_date: '2026-10-09',
            hog_rule: {
              seasons: [{ animal: 'Deer', weapon_type: 'Archery', start_date: '2026-09-12', end_date: '2026-10-09' }],
            },
          })}
        />
      </InRouter>,
    );
    expect(await screen.findByText('During deer archery season')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Details/ }));
    expect(await screen.findByText(/^Seasons it follows/)).toBeInTheDocument();
    expect(screen.getByText(/Deer · Archery: Sep 12 – Oct 9, 2026/)).toBeInTheDocument();
  });
});

describe('HuntCard at a Corps lake', () => {
  it('says the project’s permit is needed, and gives its rules, links and the seasons a rule-made hunt follows', async () => {
    const user = userEvent.setup();
    render(
      <InRouter>
        <HuntCard
          hunt={hunt({
            location_type: 'Federal Land',
            location_name: 'Allatoona Lake (USACE)',
            weapon_type: 'Archery',
            specifications: [],
            specifications_text: '',
            source_text: 'Follows Georgia’s seasons: Deer · Archery, Zone Green, 2026-09-12 – 2026-10-09',
            corps: {
              key: 'allatoona',
              name: 'Allatoona Lake',
              phone: '678-721-6700',
              url: 'https://www.sam.usace.army.mil/allatoona',
              permit: { needed: 'yes', text: '$25 a season.', url: 'https://www.recreation.gov/permits/5161616' },
              rules: ['Only in the designated hunting areas.'],
              as_of: '2026-12-15',
              rule_made: true,
            },
          })}
        />
      </InRouter>,
    );
    expect(await screen.findByText('Corps permit needed')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Details/ }));
    expect(await screen.findByText(/isn’t in DNR’s booklet/)).toBeInTheDocument();
    expect(screen.getByText(/You need the project’s hunting permit\. \$25 a season\./)).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: 'Get the permit' })).toHaveAttribute(
      'href',
      'https://www.recreation.gov/permits/5161616',
    );
    expect(screen.getByText('Deer · Archery, Zone Green, 2026-09-12 – 2026-10-09')).toBeInTheDocument();
  });
});

describe('HuntCard land flag', () => {
  it('shows the flag beside the type, and what changed in its popover', async () => {
    const user = userEvent.setup();
    render(
      <InRouter>
        <HuntCard
          hunt={hunt({
            land_change: {
              kind: 'expanded',
              season: 2025,
              age: 1,
              label: 'Expanded last season',
              acres_before: 6818,
              acres_after: 7589,
              note: 'The north tract joined the WMA.',
              source_url: 'https://georgiawildlife.com/news',
            },
          })}
        />
      </InRouter>,
    );
    await user.click(await screen.findByRole('button', { name: /^Expanded last season: About 770 acres added/ }));
    const dialog = await screen.findByRole('dialog', { hidden: true });
    expect(dialog).toHaveTextContent('About 770 acres added for 2025–26 (now 7,589).');
    expect(dialog).toHaveTextContent('The north tract joined the WMA.');
  });

  it('shows nothing on a land without one', async () => {
    render(
      <InRouter>
        <HuntCard hunt={hunt()} />
      </InRouter>,
    );
    expect(await screen.findByText('Berry College WMA')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^(New|Expanded)/ })).not.toBeInTheDocument();
  });
});

describe('HuntCard tags', () => {
  it('names an archery-only area in its own badge', async () => {
    render(
      <InRouter>
        <HuntCard hunt={hunt({ weapon_type: 'Archery', specifications: ['Archery Only Area', 'Sign-in Required'] })} />
      </InRouter>,
    );
    expect(await screen.findByText('Archery only area')).toBeInTheDocument();
    expect(screen.queryByText('Archery Only Area')).not.toBeInTheDocument();
    expect(screen.getByText('Sign-in Required')).toBeInTheDocument();
  });
});

describe('HuntCard map preview (Both view)', () => {
  it('marks the land on the map while a mouse rests on the card, not for a touch', async () => {
    const onPreviewOnMap = vi.fn();
    const { unmount } = render(
      <InRouter>
        <HuntCard hunt={hunt()} onPreviewOnMap={onPreviewOnMap} />
      </InRouter>,
    );
    const card = (await screen.findByText('Deer · Firearms')).closest('.mantine-Card-root');
    if (!card) throw new Error('no card');

    fireEvent.pointerEnter(card, { pointerType: 'touch' });
    expect(onPreviewOnMap).not.toHaveBeenCalled();

    fireEvent.pointerEnter(card, { pointerType: 'mouse' });
    expect(onPreviewOnMap).toHaveBeenLastCalledWith(true);
    fireEvent.pointerLeave(card, { pointerType: 'mouse' });
    expect(onPreviewOnMap).toHaveBeenLastCalledWith(false);

    // A card that goes away under the mouse (a new page of results) clears its preview.
    fireEvent.pointerEnter(card, { pointerType: 'mouse' });
    unmount();
    expect(onPreviewOnMap).toHaveBeenCalledTimes(4);
    expect(onPreviewOnMap).toHaveBeenLastCalledWith(false);
  });
});
