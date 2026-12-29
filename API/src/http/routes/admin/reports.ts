import { zValidator } from '@hono/zod-validator';
import { Hono } from 'hono';
import { z } from 'zod';
import { NotFoundError } from '../../../domain/errors.js';
import { thumbKey } from '../../../domain/photos.js';
import {
  NEARBY_REPORT_STATUSES,
  type NearbyAskStatus,
  type NearbyReportStatus,
  type NearbyRequestedByKind,
} from '../../../domain/nearby.js';
import type { ReportedMessage, ReportedNearbyAsk, ReportStatus } from '../../../domain/stores.js';
import { createPhotoStore } from '../../../infra/photos/index.js';
import { actingAdmin, allow } from '../../middleware/auth.js';
import type { AppEnv } from '../../types.js';
import { rejectInvalid } from '../../validation.js';

export interface AdminReportPhotoDto {
  readonly id: number;
  readonly width: number;
  readonly height: number;
  readonly alt: string;
  readonly ready: boolean;
}

export interface AdminReportPersonDto {
  readonly id: string;
  readonly name: string;
  readonly email: string;
}

export interface AdminReportDto {
  readonly id: number;
  readonly status: ReportStatus;
  readonly reason: string;
  readonly created_at: string;
  readonly resolved_at: string | null;
  readonly resolved_by_name: string | null;
  readonly reporter: AdminReportPersonDto | null;
  readonly author: AdminReportPersonDto | null;
  readonly message: {
    readonly at: string;
    readonly text: string;
    readonly removed: boolean;
    readonly photos: readonly AdminReportPhotoDto[];
  };
}

export interface AdminReportsResponse {
  readonly reports: readonly AdminReportDto[];
  readonly open: number;
}

/** A reported nearby ask: what its recipient was shown, and who asked. Never the trip or a coordinate. */
export interface AdminNearbyReportDto {
  readonly id: number;
  readonly status: NearbyReportStatus;
  readonly reason: string;
  readonly created_at: string;
  readonly resolved_at: string | null;
  readonly resolved_by_name: string | null;
  readonly reporter: AdminReportPersonDto | null;
  readonly about: AdminReportPersonDto | null;
  readonly requested_by: AdminReportPersonDto | null;
  readonly requested_by_kind: NearbyRequestedByKind;
  readonly area_label: string;
  readonly asked_at: string;
  readonly ask_status: NearbyAskStatus;
}

export interface AdminNearbyReportsResponse {
  readonly reports: readonly AdminNearbyReportDto[];
}

export interface AdminReportCountResponse {
  /** Messages and nearby asks together. */
  readonly open: number;
}

const ReportIdParamSchema = z.object({ id: z.coerce.number().int().positive() });
const ReportPhotoParamSchema = z.object({
  id: z.coerce.number().int().positive(),
  photoId: z.coerce.number().int().positive(),
});
const ReportListQuerySchema = z.object({
  status: z.enum(['open', 'removed', 'dismissed', 'all']).default('open'),
});
const NearbyReportListQuerySchema = z.object({
  status: z.enum([...NEARBY_REPORT_STATUSES, 'all']).default('open'),
});
const ReportPhotoQuerySchema = z.object({
  size: z.enum(['full', 'thumb']).default('full'),
});

const toDto = (r: ReportedMessage): AdminReportDto => ({
  id: r.id,
  status: r.status,
  reason: r.reason,
  created_at: r.createdAt,
  resolved_at: r.resolvedAt,
  resolved_by_name: r.resolvedByName,
  reporter: r.reporter,
  author: r.author,
  message: {
    at: r.message.at,
    text: r.message.text,
    removed: r.message.removed,
    photos: r.message.photos.map((p) => ({
      id: p.id,
      width: p.width,
      height: p.height,
      alt: p.alt,
      ready: p.ready,
    })),
  },
});

const toNearbyDto = (r: ReportedNearbyAsk): AdminNearbyReportDto => ({
  id: r.id,
  status: r.status,
  reason: r.reason,
  created_at: r.createdAt,
  resolved_at: r.resolvedAt,
  resolved_by_name: r.resolvedByName,
  reporter: r.reporter,
  about: r.about,
  requested_by: r.requestedBy,
  requested_by_kind: r.requestedByKind,
  area_label: r.areaLabel,
  asked_at: r.askedAt,
  ask_status: r.askStatus,
});

/**
 * Staff moderation of reported trip messages. Staff see ONLY the reported message, its photo(s), and the report reason —
 * never a trip's name, dates, plans, check-ins, other messages, or members. Opening or acting on a report is audited.
 *
 * GET  /api/admin/reports/count                  open count for sidebar badge (unaudited)
 * GET  /api/admin/reports?status=open|removed|dismissed|all
 * GET  /api/admin/reports/:id
 * GET  /api/admin/reports/:id/photos/:photoId?size=full|thumb
 * POST /api/admin/reports/:id/remove
 * POST /api/admin/reports/:id/dismiss
 *
 * Reported nearby asks ("Have you seen Sam?"): who asked, about whom, the area its recipients were shown, and the reason.
 * GET  /api/admin/reports/nearby?status=open|dismissed|all
 * POST /api/admin/reports/nearby/:id/dismiss
 */
export const adminReportRoutes = new Hono<AppEnv>()
  .get('/count', allow({ report: ['read'] }), async (c) => {
    const { reports, nearby } = c.var.deps.stores;
    const [messages, asks] = await Promise.all([reports.openCount(), nearby.openReportCount()]);
    return c.json<AdminReportCountResponse>({ open: messages + asks });
  })
  // Before `/:id`, which would read "nearby" as a report's number.
  .get(
    '/nearby',
    allow({ report: ['read'] }),
    zValidator('query', NearbyReportListQuerySchema, rejectInvalid),
    async (c) => {
      const { status } = c.req.valid('query');
      const reports = await c.var.deps.stores.nearby.listReports(status);
      await c.var.deps.stores.audit.record({
        actor: actingAdmin(c).actor,
        action: 'report.view',
        entity: 'report',
        entityId: null,
        after: { status, count: reports.length, nearbyReportIds: reports.map((r) => r.id) },
      });
      return c.json<AdminNearbyReportsResponse>({ reports: reports.map(toNearbyDto) });
    },
  )
  .post(
    '/nearby/:id/dismiss',
    allow({ report: ['resolve'] }),
    zValidator('param', ReportIdParamSchema, rejectInvalid),
    async (c) => {
      const { id } = c.req.valid('param');
      const report = await c.var.deps.stores.nearby.dismissReport(id, actingAdmin(c).actor);
      return c.json<{ report: AdminNearbyReportDto }>({ report: toNearbyDto(report) });
    },
  )
  .get('/', allow({ report: ['read'] }), zValidator('query', ReportListQuerySchema, rejectInvalid), async (c) => {
    const { status } = c.req.valid('query');
    const [reports, open] = await Promise.all([
      c.var.deps.stores.reports.list(status),
      c.var.deps.stores.reports.openCount(),
    ]);
    await c.var.deps.stores.audit.record({
      actor: actingAdmin(c).actor,
      action: 'report.view',
      entity: 'report',
      entityId: null,
      after: { status, count: reports.length, reportIds: reports.map((r) => r.id) },
    });
    return c.json<AdminReportsResponse>({ reports: reports.map(toDto), open });
  })
  .get('/:id', allow({ report: ['read'] }), zValidator('param', ReportIdParamSchema, rejectInvalid), async (c) => {
    const { id } = c.req.valid('param');
    const report = await c.var.deps.stores.reports.get(id);
    if (!report) throw new NotFoundError('No such report');
    await c.var.deps.stores.audit.record({
      actor: actingAdmin(c).actor,
      action: 'report.view',
      entity: 'report',
      entityId: String(id),
    });
    return c.json<{ report: AdminReportDto }>({ report: toDto(report) });
  })
  .get(
    '/:id/photos/:photoId',
    allow({ report: ['read'] }),
    zValidator('param', ReportPhotoParamSchema, rejectInvalid),
    zValidator('query', ReportPhotoQuerySchema, rejectInvalid),
    async (c) => {
      const { id, photoId } = c.req.valid('param');
      const { size } = c.req.valid('query');
      const found = await c.var.deps.stores.reports.getPhotoForRead(id, photoId);
      if (!found) throw new NotFoundError('No such photo');
      const photoStore = c.var.deps.photoStore ?? createPhotoStore(c.var.deps.config);
      const objectKey = size === 'thumb' && found.hasThumb ? thumbKey(found.storageKey) : found.storageKey;
      const stored = await photoStore.getStream(objectKey);
      if (!stored) throw new NotFoundError('No such photo');
      const headers = new Headers({
        'Content-Type': 'image/jpeg',
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'no-store',
        'Content-Disposition': `inline; filename="reported-photo-${String(photoId)}.jpg"`,
      });
      if (stored.size > 0) headers.set('Content-Length', String(stored.size));
      return new Response(stored.stream, { status: 200, headers });
    },
  )
  .post(
    '/:id/remove',
    allow({ report: ['resolve'] }),
    zValidator('param', ReportIdParamSchema, rejectInvalid),
    async (c) => {
      const { id } = c.req.valid('param');
      const result = await c.var.deps.stores.reports.removeMessage(id, actingAdmin(c).actor);
      void c.var.deps.photoDeleter?.flush();
      c.var.deps.tripLive?.broadcastMessage(
        result.tripId,
        {
          id: result.event.id,
          kind: 'message',
          about: result.event.about,
          by: result.event.by,
          text: '',
          note: '',
          at: result.event.at,
          received_at: null,
          rev: result.rev,
          removed: true,
        },
        result.rev,
      );
      return c.json<{ report: AdminReportDto }>({ report: toDto(result.report) });
    },
  )
  .post(
    '/:id/dismiss',
    allow({ report: ['resolve'] }),
    zValidator('param', ReportIdParamSchema, rejectInvalid),
    async (c) => {
      const { id } = c.req.valid('param');
      const report = await c.var.deps.stores.reports.dismiss(id, actingAdmin(c).actor);
      return c.json<{ report: AdminReportDto }>({ report: toDto(report) });
    },
  );
