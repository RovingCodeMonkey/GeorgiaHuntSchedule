import { PAGE_ROUTES } from '@ga-hunts/api/addresses';
import { describe, expect, it } from 'vitest';
import { createAppRouter } from '../../src/app/router';

describe('the list of pages the server knows', () => {
  it("is the router's: the server answers 404 for any other address", () => {
    const { routesByPath } = createAppRouter('/hunt/georgia');
    const own = Object.keys(routesByPath).map((path) => (path === '/' ? path : path.replace(/\/$/, '')));
    expect([...new Set(own)].sort()).toEqual(Object.keys(PAGE_ROUTES).sort());
  });
});
