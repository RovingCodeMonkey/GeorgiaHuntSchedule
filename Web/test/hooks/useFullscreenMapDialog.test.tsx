import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { JSX } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { useFullscreenMapDialog } from '../../src/hooks/useFullscreenMapDialog';

function Page({ layout = 'phone' }: { readonly layout?: string }): JSX.Element {
  const { expanded, toggle, dialogProps } = useFullscreenMapDialog();
  return (
    <>
      <div key={layout} {...dialogProps('Cedar Creek map')}>
        <button type="button" data-map-expand onClick={toggle}>
          {expanded ? 'Shrink' : 'Expand'}
        </button>
        <button type="button">Zoom in</button>
      </div>
      <div role="dialog" aria-label="A pin's card">
        <button type="button">Directions</button>
      </div>
    </>
  );
}

const map = () => screen.queryByRole('dialog', { name: 'Cedar Creek map' });

afterEach(() => {
  document.body.style.overflow = '';
});

describe('a map filling the window', () => {
  it('is a dialog that holds the page still, and gives both back', async () => {
    const user = userEvent.setup();
    document.body.style.overflow = 'clip';
    render(<Page />);
    expect(map()).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Expand' }));
    expect(map()).toHaveAttribute('aria-modal', 'true');
    expect(document.body.style.overflow).toBe('hidden');

    await user.click(screen.getByRole('button', { name: 'Shrink' }));
    expect(map()).toBeNull();
    expect(document.body.style.overflow).toBe('clip');
  });

  it('shrinks on Escape, with the focus back on its button', async () => {
    const user = userEvent.setup();
    render(<Page />);
    await user.click(screen.getByRole('button', { name: 'Expand' }));
    await user.click(screen.getByRole('button', { name: 'Zoom in' }));
    await user.keyboard('{Escape}');
    expect(map()).toBeNull();
    expect(screen.getByRole('button', { name: 'Expand' })).toHaveFocus();
  });

  it('still shrinks after the window changed to another layout, with its own map', async () => {
    const user = userEvent.setup();
    const { rerender } = render(<Page />);
    await user.click(screen.getByRole('button', { name: 'Expand' }));
    rerender(<Page layout="desktop" />);
    await user.click(screen.getByRole('button', { name: 'Zoom in' }));
    await user.keyboard('{Escape}');
    expect(map()).toBeNull();
    expect(screen.getByRole('button', { name: 'Expand' })).toHaveFocus();
  });

  it('leaves an Escape inside another dialog to that dialog', async () => {
    const user = userEvent.setup();
    render(<Page />);
    await user.click(screen.getByRole('button', { name: 'Expand' }));
    await user.click(screen.getByRole('button', { name: 'Directions' }));
    await user.keyboard('{Escape}');
    expect(map()).toBeInTheDocument();
  });

  it('lets the page scroll again when it is left while expanded', async () => {
    const user = userEvent.setup();
    const { unmount } = render(<Page />);
    await user.click(screen.getByRole('button', { name: 'Expand' }));
    unmount();
    expect(document.body.style.overflow).toBe('');
  });
});
