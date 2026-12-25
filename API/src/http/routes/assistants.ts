/**
 * Account endpoints for managing linked AI assistants (`/api/me/assistants`).
 * Cookie session only (`requireSession`), never cached (`no-store`).
 * Linking/unlinking are account events (audited); mark change snapshots are personal (not audited).
 */
import { zValidator } from '@hono/zod-validator';
import { Hono } from 'hono';
import {
  AssistantChangeIdParamSchema,
  assistantIdentityOf,
  UnlinkAssistantBodySchema,
} from '../../domain/assistants.js';
import type { LinkedAssistant } from '../../domain/stores.js';
import { actorOf, requireSession } from '../middleware/auth.js';
import { rateLimit } from '../middleware/rate-limit.js';
import type { AppEnv } from '../types.js';
import { rejectInvalid } from '../validation.js';

export interface AssistantLastChangeDto {
  readonly id: number;
  readonly created_at: string;
  readonly undone_at: string | null;
  readonly summary: string;
  readonly item_count: number;
}

export interface LinkedAssistantDto {
  readonly client_id: string;
  readonly host: string;
  readonly is_localhost: boolean;
  readonly name: string | null;
  readonly scopes: readonly string[];
  readonly linked_at: string;
  readonly last_used_at: string | null;
  readonly last_change: AssistantLastChangeDto | null;
}

export interface MyAssistantsResponse {
  readonly enabled: boolean;
  readonly assistants: readonly LinkedAssistantDto[];
}

export interface UnlinkAssistantResponse {
  readonly unlinked: boolean;
}

export interface UndoAssistantChangeResponse {
  readonly reverted: readonly { readonly hunt_id: number; readonly location_name: string }[];
  readonly skipped: readonly { readonly hunt_id: number; readonly location_name: string }[];
}

function toDto(a: LinkedAssistant): LinkedAssistantDto {
  return {
    client_id: a.clientId,
    host: a.host,
    is_localhost: a.isLocalhost,
    name: a.name,
    scopes: a.scopes,
    linked_at: a.linkedAt,
    last_used_at: a.lastUsedAt,
    last_change: a.lastChange && {
      id: a.lastChange.id,
      created_at: a.lastChange.createdAt,
      undone_at: a.lastChange.undoneAt,
      summary: a.lastChange.summary,
      item_count: a.lastChange.itemCount,
    },
  };
}

const writeLimit = rateLimit({
  max: 60,
  windowMs: 60_000,
  message: 'Too many changes in a short time. Wait a moment.',
});

export const assistantRoutes = new Hono<AppEnv>()
  .get('/', requireSession, async (c) => {
    c.header('Cache-Control', 'no-store');
    const assistants = await c.var.deps.stores.assistants.listLinked(c.var.session.user.id);
    const body: MyAssistantsResponse = {
      enabled: c.var.deps.config.assistants,
      assistants: assistants.map(toDto),
    };
    return c.json(body);
  })
  .post(
    '/unlink',
    requireSession,
    writeLimit,
    zValidator('json', UnlinkAssistantBodySchema, rejectInvalid),
    async (c) => {
      c.header('Cache-Control', 'no-store');
      const userId = c.var.session.user.id;
      const { client_id: clientId } = c.req.valid('json');
      const unlinked = await c.var.deps.stores.assistants.unlink(userId, clientId);
      if (unlinked) {
        const { host } = assistantIdentityOf(clientId);
        await c.var.deps.stores.audit.record({
          actor: actorOf(c),
          action: 'assistant.unlink',
          entity: 'user',
          entityId: userId,
          after: { clientId, host },
        });
      }
      const body: UnlinkAssistantResponse = { unlinked };
      return c.json(body);
    },
  )
  .post(
    '/changes/:changeId/undo',
    requireSession,
    writeLimit,
    zValidator('param', AssistantChangeIdParamSchema, rejectInvalid),
    async (c) => {
      c.header('Cache-Control', 'no-store');
      const { changeId } = c.req.valid('param');
      const result = await c.var.deps.stores.assistants.undoChange(c.var.session.user.id, changeId);
      const body: UndoAssistantChangeResponse = {
        reverted: result.reverted.map((r) => ({ hunt_id: r.huntId, location_name: r.locationName })),
        skipped: result.skipped.map((s) => ({ hunt_id: s.huntId, location_name: s.locationName })),
      };
      return c.json(body);
    },
  );
