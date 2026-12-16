import { QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { setupServer } from 'msw/node';
import type { ReactNode } from 'react';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { useCalendarMonth, useCalendarMonths } from '../../src/api/queries';
import { createQueryClient } from '../../src/app/providers';
import { meHandler } from '../msw/auth';
import { calendarMonthHandler, calendarMonthsHandler } from '../msw/calendar';

const server = setupServer();
beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' });
});
afterEach(() => {
  server.resetHandlers();
});
afterAll(() => {
  server.close();
});

function wrapper() {
  const queryClient = createQueryClient({ retry: false });
  const Wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  return { queryClient, Wrapper };
}

describe('calendar month hooks', () => {
  it('counts the month grid per day, keyed under the viewer scope', async () => {
    const asked: Record<string, unknown>[] = [];
    server.use(meHandler(), calendarMonthHandler({ '2026-09-12': 4 }, { undated: 2, next_open: '2026-10-17' }, asked));
    const { queryClient, Wrapper } = wrapper();
    const body = { season: ['2026'], from: '2026-08-31', to: '2026-10-11' };
    const { result } = renderHook(() => useCalendarMonth(body), { wrapper: Wrapper });

    await waitFor(() => {
      expect(result.current.data).toBeDefined();
    });
    expect(result.current.data?.days).toHaveLength(42);
    expect(result.current.data?.days.find((d) => d.date === '2026-09-12')?.open).toBe(4);
    expect(result.current.data).toMatchObject({ undated: 2, next_open: '2026-10-17' });
    expect(asked).toEqual([body]);
    // Signed out: the anonymous key, which offline field mode may keep.
    expect(queryClient.getQueryData(['hunts', 'calendar-month', 'anon', body])).toBeDefined();
  });

  it('counts the month rail per month', async () => {
    const months = [
      { month: '2026-08', open: 0, opens: 0 },
      { month: '2026-09', open: 12, opens: 9 },
    ];
    server.use(meHandler(), calendarMonthsHandler(months));
    const { Wrapper } = wrapper();
    const { result } = renderHook(() => useCalendarMonths({ season: ['2026'] }), { wrapper: Wrapper });

    await waitFor(() => {
      expect(result.current.data?.months).toEqual(months);
    });
  });

  it('asks nothing without a body', () => {
    server.use(meHandler());
    const { Wrapper } = wrapper();
    const { result } = renderHook(() => useCalendarMonth(null), { wrapper: Wrapper });
    expect(result.current.fetchStatus).toBe('idle');
  });
});
