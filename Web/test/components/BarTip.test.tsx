import { MantineProvider } from '@mantine/core';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { BarTip } from '../../src/components/area/BarTip';

const LABEL = 'Deer · Archery: Sep 12 – Oct 9';

function renderBar() {
  render(
    // `env="test"`: jsdom gives every element a zero-size box, so floating-ui reports the bar as
    // detached and Mantine hides the tooltip (`display: none`) once its position is worked out.
    // Without it, finding the tooltip raced that update and failed about one run in three.
    <MantineProvider env="test">
      <BarTip label={LABEL} className="bar" style={{ left: '10%', width: '20%' }} />
      <p>Elsewhere</p>
    </MantineProvider>,
  );
  return screen.getByRole('button', { name: LABEL });
}

describe('BarTip', () => {
  it('shows its dates on keyboard focus, and Escape hides them', async () => {
    const user = userEvent.setup();
    renderBar();
    await user.tab();
    expect(await screen.findByRole('tooltip')).toHaveTextContent(LABEL);
    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    });
  });

  it('shows its dates on a tap, and a tap elsewhere hides them', async () => {
    const bar = renderBar();
    fireEvent.touchStart(bar);
    fireEvent.click(bar);
    expect(await screen.findByRole('tooltip')).toHaveTextContent(LABEL);
    fireEvent.touchStart(screen.getByText('Elsewhere'));
    await waitFor(() => {
      expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    });
  });
});
