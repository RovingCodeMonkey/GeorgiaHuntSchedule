import { beforeAll, describe, expect, it, vi } from 'vitest';
import type * as PermissionsModule from '../../src/domain/permissions.js';
import { authApp, signedInUser, type AuthApp } from '../helpers/auth.js';
import { ADMIN_ROUTES } from '../helpers/admin-routes.js';

/**
 * A role that may enter the admin area but holds no other permission. If a route forgot its
 * `allow(...)`, this staff member would get through and the test would fail.
 */
vi.mock('../../src/domain/permissions.js', async (importOriginal) => {
  const actual = await importOriginal<typeof PermissionsModule>();
  return {
    ...actual,
    hasPermission: (role: string | null | undefined, requested: PermissionsModule.Permissions): boolean => {
      const resources = Object.keys(requested);
      return resources.length === 1 && resources[0] === 'adminArea' && actual.hasPermission(role, requested);
    },
  };
});

describe('every /api/admin route names its own permission', () => {
  let ctx: AuthApp;
  let cookie: string;
  beforeAll(async () => {
    ctx = authApp();
    cookie = (await signedInUser(ctx, { email: 'area-only@example.org', totp: true })).cookie;
  });

  it.each(ADMIN_ROUTES)('$method $path', async ({ method, path }) => {
    const res = await ctx.request(path, { method, cookie, json: method === 'GET' ? undefined : {} });
    expect(res.status).toBe(403);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe('FORBIDDEN');
  });
});
