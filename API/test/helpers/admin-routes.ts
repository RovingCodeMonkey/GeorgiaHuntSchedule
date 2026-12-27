import { adminRoutes } from '../../src/http/routes/admin/index.js';

/** Every route the admin router declares (method + path with sample parameters). */
export const ADMIN_ROUTES: readonly { method: string; path: string }[] = [
  ...new Map(
    adminRoutes.routes
      .filter((r) => r.method !== 'ALL')
      .map((r) => {
        const path = `/api/admin${r.path}`
          .replace(':kind', 'animal')
          .replace(':key', 'wma-summaries')
          .replace(':season', '2026')
          .replace(':page', '1')
          .replace(/:id|:photoId|:n\b/g, '1')
          .replace(/\/$/, '');
        return [`${r.method} ${path}`, { method: r.method, path }] as const;
      }),
  ).values(),
];
