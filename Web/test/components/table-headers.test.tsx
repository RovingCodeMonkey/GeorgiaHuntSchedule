import { MantineProvider } from '@mantine/core';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import type { HuntDto } from '../../src/api/client';
import { HuntsTable } from '../../src/components/results/HuntsTable';
import { huntDto } from '../msw/hunts';
import { InRouter } from '../router';

const antlers: NonNullable<HuntDto['antlers']> = {
  score_eighths: 1300,
  kind: 'scored',
  non_typical: true,
  method: 'Firearms',
  county: null,
};

it('explains a column on keyboard focus and closes on Escape, whether the column sorts or not', async () => {
  const user = userEvent.setup();
  render(
    <InRouter>
      {/* `env="test"`: without sizes in jsdom, Mantine would hide the open tooltip (see BarTip.test.tsx). */}
      <MantineProvider env="test">
        <HuntsTable
          hunts={[huntDto({ animal: 'Deer', antlers })]}
          sort={[{ key: 'trophy_success', descending: true }]}
          showDistance={false}
          showRut={false}
          nearby={null}
          dates={{}}
          onSort={vi.fn()}
        />
      </MantineProvider>
    </InRouter>,
  );
  for (const [column, hint] of [
    ['Best buck', /^Best buck on record in the area/],
    ['Buck success', /^Bucks taken ÷ hunters/],
    ['Dates', /^Sorts by the first day/],
  ] as const) {
    const header = await screen.findByRole('columnheader', { name: column });
    expect(header).not.toHaveAttribute('title');
    const button = screen.getByRole('button', { name: column });
    for (let i = 0; i < 30 && document.activeElement !== button; i += 1) await user.tab();
    expect(await screen.findByRole('tooltip')).toHaveTextContent(hint);
    expect(button).toHaveAccessibleDescription(hint);
    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    });
  }
});
