import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ActiveChips } from '../../src/components/filters/ActiveChips';
import { FilterPanel } from '../../src/components/filters/FilterPanel';
import { HarvestChips } from '../../src/components/harvest/HarvestChips';
import { Header } from '../../src/components/layout/Header';
import { PageShell } from '../../src/components/layout/PageShell';
import { MAIN_CONTENT_ID } from '../../src/components/layout/SkipLink';
import { InRouter } from '../router';

describe('accessibility fixes', () => {
  it('exposes ActiveChips and HarvestChips remove buttons to keyboard and screen readers', async () => {
    render(
      <InRouter>
        <ActiveChips
          search={{ animal: ['Deer'] }}
          datesLabel={null}
          hasLocation={false}
          landNames={new Map()}
          update={vi.fn()}
          onClearAll={vi.fn()}
        />
        <HarvestChips
          state={{ weapon: ['Archery'] }}
          options={undefined}
          update={vi.fn()}
          onClearAll={vi.fn()}
        />
      </InRouter>,
    );

    const removeDeer = await screen.findByRole('button', { name: 'Remove Deer' });
    expect(removeDeer).toHaveAttribute('aria-hidden', 'false');
    expect(removeDeer).toHaveAttribute('tabindex', '0');

    const removeArchery = screen.getByRole('button', { name: 'Remove Archery' });
    expect(removeArchery).toHaveAttribute('aria-hidden', 'false');
    expect(removeArchery).toHaveAttribute('tabindex', '0');
  });

  it('renders a single h1 in Header and an accessible View radiogroup with radio names', async () => {
    render(
      <InRouter>
        <Header
          seasons={[2026]}
          season={2026}
          onSeasonChange={vi.fn()}
          view="list"
          views={['list', 'map', 'calendar']}
          onViewChange={vi.fn()}
          showFilterButton={false}
          filtersOpen={false}
          activeFilters={0}
          onToggleFilters={vi.fn()}
        />
      </InRouter>,
    );

    expect(await screen.findAllByRole('heading', { level: 1 })).toHaveLength(1);
    const radiogroup = screen.getByRole('radiogroup', { name: 'View' });
    expect(radiogroup).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'List' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Map' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Calendar' })).toBeInTheDocument();
  });

  it('renders a skip link targeting #main-content in PageShell without an extra h1', async () => {
    render(
      <InRouter>
        <PageShell>
          <h1>Friends</h1>
        </PageShell>
      </InRouter>,
    );

    const skip = await screen.findByRole('link', { name: 'Skip to main content' });
    expect(skip).toHaveAttribute('href', `#${MAIN_CONTENT_ID}`);
    const main = screen.getByRole('main');
    expect(main).toHaveAttribute('id', MAIN_CONTENT_ID);
    expect(main).toHaveAttribute('tabindex', '-1');
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
  });

  it('shows a retry alert in FilterPanel when options fail to load', async () => {
    const user = userEvent.setup();
    const onRetryOptions = vi.fn();
    render(
      <InRouter>
        <FilterPanel
          search={{}}
          update={vi.fn()}
          onReset={vi.fn()}
          options={undefined}
          optionsLoading={false}
          optionsError={new Error('Network down')}
          onRetryOptions={onRetryOptions}
          locationSource={null}
          geoStatus="idle"
          onLocate={vi.fn()}
          onPickOnMap={vi.fn()}
          onClearLocation={vi.fn()}
          when="now"
          dates={{}}
          showDistance={true}
        />
      </InRouter>,
    );

    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load filters');
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetryOptions).toHaveBeenCalledOnce();
  });
});
