import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { HuntDto } from '../../src/api/client';
import { BookletButton } from '../../src/components/booklet/BookletButton';
import { HuntCard } from '../../src/components/results/HuntCard';
import { huntDto } from '../msw/hunts';
import { bookletHandlers, huntBooklet, TABLE } from '../msw/booklet';
import { InRouter } from '../router';

const requests: number[] = [];
const server = setupServer(
  ...bookletHandlers(
    {
      1: huntBooklet(),
      2: huntBooklet({ staff_edited: true }),
      3: huntBooklet({ excerpt: TABLE, lines: [1] }),
    },
    {},
    requests,
  ),
);

beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' });
});
afterEach(() => {
  server.resetHandlers();
  requests.length = 0;
});
afterAll(() => {
  server.close();
});

const hunt = (overrides: Partial<HuntDto> = {}): HuntDto =>
  huntDto({
    id: 1,
    location_name: 'Allatoona WMA',
    weapon_type: 'Firearms',
    source_page: 30,
    source_text: 'HC Oct. 18-31',
    has_excerpt: true,
    ...overrides,
  });

async function openDetails(h: HuntDto): Promise<ReturnType<typeof userEvent.setup>> {
  const user = userEvent.setup();
  render(
    <InRouter>
      <HuntCard hunt={h} />
    </InRouter>,
  );
  await user.click(await screen.findByRole('button', { name: 'Details' }));
  return user;
}

describe('HuntCard "From the booklet"', () => {
  it("loads the listing only when Details open, and marks the hunt's own line", async () => {
    const user = userEvent.setup();
    render(
      <InRouter>
        <HuntCard hunt={hunt()} />
      </InRouter>,
    );
    await screen.findByRole('button', { name: 'Details' });
    expect(requests).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'Details' }));

    expect(await screen.findByText('(2025–2026 booklet, pages 30–31)')).toBeInTheDocument();
    expect(requests).toEqual([1]);
    expect(screen.getByText('ALLATOONA WMA')).toBeInTheDocument();
    expect(screen.getAllByText('Specialty Hunt')).toHaveLength(2);
    expect(screen.getByText('Youth Hunt')).toBeInTheDocument();
    const current = screen.getByText('Oct. 18-31').closest('[aria-current="true"]');
    expect(current).not.toBeNull();
    expect(within(current as HTMLElement).getByText(/This hunt/)).toBeInTheDocument();
    expect(screen.getByText('Nov. 1-Jan. 1').closest('[aria-current]')).toBeNull();
    // The old one-line source is gone.
    expect(screen.queryByText(/Booklet \(PDF page/)).not.toBeInTheDocument();
  });

  it('folds the directions behind a toggle', async () => {
    const user = await openDetails(hunt());
    const toggle = await screen.findByRole('button', { name: 'Directions' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await user.click(toggle);
    expect(screen.getByRole('button', { name: 'Hide directions' })).toHaveAttribute('aria-expanded', 'true');
    await waitFor(() => {
      expect(screen.getByText(/From Cartersville/)).toBeVisible();
    });
  });

  it('says when staff corrected the hunt', async () => {
    await openDetails(hunt({ id: 2 }));
    expect(await screen.findByText('Staff corrected this hunt; the booklet printed:')).toBeInTheDocument();
  });

  it("shows a statewide table's title, headings, the hunt's row and its notes", async () => {
    await openDetails(hunt({ id: 3, location_type: 'Statewide', location_name: 'Yellow Zone' }));
    expect(await screen.findByText('YELLOW')).toBeInTheDocument();
    expect(screen.getByRole('rowheader', { name: 'EQUIPMENT' })).toBeInTheDocument();
    expect(screen.getByText('Primitive Weapons')).toBeInTheDocument();
    expect(screen.queryByText('Archery')).not.toBeInTheDocument();
    expect(screen.getByText('Firearms: see the zone map.')).toBeInTheDocument();
  });

  it("keeps today's line for a hunt without an excerpt, and asks for nothing", async () => {
    await openDetails(hunt({ has_excerpt: false }));
    expect(screen.getByText(/Booklet \(PDF page 30\)/)).toBeInTheDocument();
    expect(requests).toEqual([]);
  });

  it("falls back to today's line when the excerpt is missing", async () => {
    await openDetails(hunt({ id: 9 }));
    expect(await screen.findByText(/Booklet \(PDF page 30\)/)).toBeInTheDocument();
  });
});

describe('BookletButton', () => {
  it('opens the listing in a modal, named after the hunt', async () => {
    const user = userEvent.setup();
    render(
      <InRouter>
        <BookletButton hunt={hunt()} />
      </InRouter>,
    );
    await user.click(await screen.findByRole('button', { name: 'Booklet text: Deer · Firearms at Allatoona WMA' }));
    const dialog = await screen.findByRole('dialog', { name: 'Deer · Firearms at Allatoona WMA' });
    expect(await within(dialog).findByText('ALLATOONA WMA')).toBeInTheDocument();
  });

  it('links phone numbers inside booklet excerpts as tel: links', async () => {
    await openDetails(hunt());
    const phoneLink = await screen.findByRole('link', { name: '706.295.6041' });
    expect(phoneLink).toHaveAttribute('href', 'tel:7062956041');
  });

  it('shows nothing for a hunt without an excerpt', async () => {
    render(
      <InRouter>
        <p>row</p>
        <BookletButton hunt={hunt({ has_excerpt: false })} />
      </InRouter>,
    );
    await screen.findByText('row');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
