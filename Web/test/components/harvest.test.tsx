import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { HuntDto } from '../../src/api/client';
import { averageHint, historyLine, lastSeasonIsOlder } from '../../src/components/results/harvest';
import { HuntCard } from '../../src/components/results/HuntCard';
import { HuntsTable } from '../../src/components/results/HuntsTable';
import { InRouter } from '../router';

const hunt = (overrides: Partial<HuntDto> = {}): HuntDto => ({
  id: 1,
  season_start_year: 2026,
  import_id: 1,
  public_land_id: 1,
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
  last_season: 2025,
  last_hunters: 461,
  last_harvest: 85,
  last_success: 85 / 461,
  avg_success: 0.21,
  avg_seasons: 6,
  avg_first_season: 2020,
  rut: null,
  notices: [],
  nearby_harvest: null,
  acorns: null,
  hog_rule: null,
  has_excerpt: false,
  corps: null,
  land_change: null,
  ...overrides,
});

const NO_HISTORY: Partial<HuntDto> = {
  last_season: null,
  last_hunters: null,
  last_harvest: null,
  last_success: null,
  avg_success: null,
  avg_seasons: null,
  avg_first_season: null,
};

describe('HuntsTable headers', () => {
  it('tells screen readers which column sorts, and which way', async () => {
    render(
      <InRouter>
        <HuntsTable
          hunts={[hunt()]}
          sort={[{ key: 'avg_success', descending: true }]}
          showDistance={false}
          showRut
          nearby={null}
          dates={{}}
          onSort={() => undefined}
        />
      </InRouter>,
    );
    const header = await screen.findByRole('columnheader', { name: 'Avg success' });
    expect(header).toHaveAttribute('aria-sort', 'descending');
    expect(screen.getByRole('columnheader', { name: 'Start' })).not.toHaveAttribute('aria-sort');
  });
});

describe('harvest history labels', () => {
  it("writes the card line, leaving out an average that is only last season's", () => {
    expect(historyLine(hunt())).toBe('2025: 85 deer by 461 hunters (18%) · avg 21% over 6 seasons');
    expect(historyLine(hunt({ animal: 'Bear', last_harvest: 1, avg_seasons: 1 }))).toBe(
      '2025: 1 bear by 461 hunters (18%)',
    );
    expect(historyLine(hunt(NO_HISTORY))).toBeNull();
  });

  it('notes when the latest figures are older than last season, and what the average covers', () => {
    expect(lastSeasonIsOlder(hunt())).toBe(false);
    expect(lastSeasonIsOlder(hunt({ last_season: 2023 }))).toBe(true);
    expect(lastSeasonIsOlder(hunt(NO_HISTORY))).toBe(false);
    expect(averageHint(hunt())).toBe(
      'Weighted toward recent seasons (6 since 2020); small hunts lean toward the typical rate',
    );
    expect(averageHint(hunt({ avg_seasons: 1, avg_first_season: 2025 }))).toBe(
      'From the 2025 season; small hunts lean toward the typical rate',
    );
  });
});

describe('harvest history in results', () => {
  it('shows last season and the average in the table, and sorts on them', async () => {
    const onSort = vi.fn();
    render(
      <InRouter>
        <HuntsTable
          hunts={[hunt(), hunt({ id: 2, last_season: 2023 }), hunt({ id: 3, ...NO_HISTORY, public_land_id: null })]}
          sort={[{ key: 'avg_success', descending: true }]}
          showDistance={false}
          showRut
          nearby={null}
          dates={{}}
          onSort={onSort}
        />
      </InRouter>,
    );
    await screen.findByRole('table');
    // A hunt on public land links to its area page.
    expect(screen.getAllByRole('link', { name: 'Berry College WMA' })[0]).toHaveAttribute(
      'href',
      '/area/1?season=2026',
    );
    expect(screen.getAllByRole('link', { name: 'Berry College WMA' })).toHaveLength(2);
    const row = (n: number) => within(screen.getAllByRole('row')[n] ?? document.body);
    expect(row(1).getByText('461')).toBeInTheDocument();
    expect(row(1).getByText('85')).toBeInTheDocument();
    expect(row(1).getByText('18%')).toBeInTheDocument();
    expect(row(1).getByText('21%')).toBeInTheDocument();
    expect(row(2).getByText('2023')).toBeInTheDocument();
    expect(row(3).getAllByText('—')).toHaveLength(4);

    await userEvent.setup().click(screen.getByRole('button', { name: /^Success/ }));
    expect(onSort).toHaveBeenCalledWith('last_success');
  });

  it('adds a line to the card only when there is history', async () => {
    const { rerender } = render(
      <InRouter>
        <HuntCard hunt={hunt()} />
      </InRouter>,
    );
    expect(await screen.findByText('2025: 85 deer by 461 hunters (18%) · avg 21% over 6 seasons')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Area page' })).toHaveAttribute('href', '/area/1?season=2026');
    rerender(
      <InRouter>
        <HuntCard hunt={hunt({ ...NO_HISTORY, public_land_id: null })} />
      </InRouter>,
    );
    await waitFor(() => {
      expect(screen.queryByText(/hunters/)).not.toBeInTheDocument();
    });
    expect(screen.queryByRole('link', { name: 'Area page' })).not.toBeInTheDocument();
  });
});
