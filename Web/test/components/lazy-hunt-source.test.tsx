/** A hunt's details when the file with the booklet's part can't be fetched (weak signal, or a newer release). */
import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { LazyHuntSource } from '../../src/components/booklet/LazyHuntSource';
import { huntDto } from '../msw/hunts';
import { InRouter } from '../router';

vi.mock('../../src/components/booklet/HuntSource', () => {
  throw new Error('Failed to fetch dynamically imported module');
});

it('says so in its place, and leaves the rest of the page standing', async () => {
  render(
    <InRouter>
      <p>The rest of the page</p>
      <LazyHuntSource hunt={huntDto()} enabled />
      <LazyHuntSource hunt={huntDto()} enabled>
        <p>Seasons it follows</p>
      </LazyHuntSource>
    </InRouter>,
  );
  expect(await screen.findByText(/^The booklet’s text didn’t load\./)).toBeInTheDocument();
  expect(screen.getByText('Seasons it follows')).toBeInTheDocument();
  expect(screen.getByText('The rest of the page')).toBeInTheDocument();
});
