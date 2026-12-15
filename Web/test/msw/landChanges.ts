import { http, HttpResponse } from 'msw';
import type { AdminLandChangeDto, AdminLandChangesResponse } from '../../src/admin/api';
import type { LandChangeDto } from '../../src/api/client';

/** A flag as staff see it; an unreviewed import flag on Allatoona WMA by default. */
export function adminLandChange(overrides: Partial<AdminLandChangeDto> = {}): AdminLandChangeDto {
  return {
    id: 1,
    public_land_id: 3,
    land_name: 'Allatoona WMA',
    kind: 'expanded',
    season: 2026,
    acres_before: 6818,
    acres_after: 7589,
    note: null,
    source_url: null,
    origin: 'import',
    dismissed_at: null,
    dismissed_by: null,
    reviewed_at: null,
    created_at: '2026-12-15T00:00:00Z',
    version: 1,
    ...overrides,
  };
}

/** A hunt's flag (`HuntDto.land_change`). */
export function landChange(overrides: Partial<LandChangeDto> = {}): LandChangeDto {
  return {
    kind: 'new',
    season: 2026,
    age: 0,
    label: 'New',
    acres_before: null,
    acres_after: 41,
    note: null,
    source_url: null,
    ...overrides,
  };
}

/** `/api/admin/land-changes` in memory: the list, Keep, Remove, Restore and Add. */
export function landChangeHandlers(initial: readonly AdminLandChangeDto[]) {
  const state = { changes: [...initial], requests: [] as { path: string; body: unknown }[] };
  const response = (): AdminLandChangesResponse => ({
    changes: state.changes,
    latestSeason: 2026,
    unreviewed: state.changes.filter(
      (c) => c.season === 2026 && c.origin === 'import' && c.reviewed_at === null && c.dismissed_at === null,
    ).length,
  });
  const update = (id: number, patch: Partial<AdminLandChangeDto>): AdminLandChangeDto | undefined => {
    const at = state.changes.findIndex((c) => c.id === id);
    const old = state.changes[at];
    if (!old) return undefined;
    const next = { ...old, ...patch, version: old.version + 1 };
    state.changes[at] = next;
    return next;
  };
  const handlers = [
    http.get('*/api/admin/land-changes', () => HttpResponse.json(response())),
    http.post('*/api/admin/land-changes/:id/:action', async ({ params, request }) => {
      const body = (await request.json()) as { version: number };
      state.requests.push({ path: `${String(params.id)}/${String(params.action)}`, body });
      const now = '2026-12-15T12:00:00Z';
      const patch: Partial<AdminLandChangeDto> =
        params.action === 'dismiss'
          ? { dismissed_at: now, dismissed_by: 'staff@example.org', reviewed_at: now }
          : params.action === 'restore'
            ? { dismissed_at: null, dismissed_by: null, reviewed_at: now }
            : { reviewed_at: now };
      const next = update(Number(params.id), patch);
      return next ? HttpResponse.json(next) : HttpResponse.json({ error: 'NOT_FOUND' }, { status: 404 });
    }),
    http.post('*/api/admin/land-changes', async ({ request }) => {
      const body = (await request.json()) as Record<string, unknown>;
      state.requests.push({ path: 'add', body });
      const added = adminLandChange({
        id: state.changes.length + 100,
        public_land_id: Number(body.public_land_id),
        land_name: 'Added land',
        kind: body.kind as AdminLandChangeDto['kind'],
        season: Number(body.season),
        origin: 'staff',
        acres_before: null,
        acres_after: null,
      });
      state.changes.push(added);
      return HttpResponse.json(added, { status: 201 });
    }),
  ];
  return { handlers, state };
}
