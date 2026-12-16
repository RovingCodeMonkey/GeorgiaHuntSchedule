import { MantineProvider } from '@mantine/core';
import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { OfflineBanner } from '../../src/components/layout/OfflineBanner';

describe('OfflineBanner', () => {
  afterEach(() => {
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
  });

  it('renders nothing online and shows the offline alert when offline', () => {
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
    render(
      <MantineProvider>
        <OfflineBanner />
      </MantineProvider>,
    );
    expect(screen.queryByRole('status')).not.toBeInTheDocument();

    act(() => {
      Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
      window.dispatchEvent(new Event('offline'));
    });
    expect(screen.getByRole('status')).toHaveTextContent(/You're offline\./);
  });
});
