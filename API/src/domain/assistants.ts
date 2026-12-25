/**
 * Domain rules, scopes, host allowlist, identity helpers, and canonical approval-payload hashing
 * for linked AI assistants (`docs/plans/2026-12-ai-hunt-planning/README.md`).
 */
import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { DayRange } from './mark-days.js';
import type { HuntMark } from './marks.js';

/** Resource scopes advertised in RFC 9728 protected-resource metadata. */
export const ASSISTANT_RESOURCE_SCOPES = ['hunts:read', 'hunts:write'] as const;
export type AssistantResourceScope = (typeof ASSISTANT_RESOURCE_SCOPES)[number];

/** Full OAuth scopes offered by the authorization server (includes refresh token support). */
export const ASSISTANT_OAUTH_SCOPES = ['hunts:read', 'hunts:write', 'offline_access'] as const;

export const APPROVAL_TOKEN_TTL_MS = 15 * 60_000;
export const ASSISTANT_CHANGE_RETENTION_DAYS = 90;
export const ASSISTANT_ACCESS_TOKEN_SECONDS = 15 * 60;
export const ASSISTANT_REFRESH_TOKEN_SECONDS = 30 * 24 * 60 * 60;

/**
 * Assistant hosts permitted to receive Approve / write capability on plan cards.
 * Matched by the lowercase hostname of the client's CIMD URL (never its self-claimed name).
 */
export const CARD_WRITE_ALLOWED_HOSTS: ReadonlySet<string> = new Set([
  'claude.ai',
  'www.claude.ai',
  'anthropic.com',
  'chatgpt.com',
  'chat.openai.com',
]);

export interface AssistantIdentity {
  readonly host: string;
  readonly isLocalhost: boolean;
}

/**
 * Extracts the host identity from a client_id URL and flags localhost/loopback addresses.
 * Falls back gracefully for non-URL client IDs (e.g. unit test identifiers).
 */
export function assistantIdentityOf(clientId: string): AssistantIdentity {
  try {
    const parsed = new URL(clientId);
    const rawHost = parsed.hostname.toLowerCase();
    const unbracketed = rawHost.startsWith('[') && rawHost.endsWith(']') ? rawHost.slice(1, -1) : rawHost;
    const isLocalhost =
      unbracketed === 'localhost' ||
      unbracketed.endsWith('.localhost') ||
      unbracketed === '::1' ||
      unbracketed.startsWith('127.');
    return { host: rawHost, isLocalhost };
  } catch {
    const lower = clientId.trim().toLowerCase();
    const isLocalhost = lower === 'localhost' || lower === '127.0.0.1' || lower === '::1';
    return { host: clientId, isLocalhost };
  }
}

export function isCardWriteAllowedHost(
  clientId: string,
  allowlist: ReadonlySet<string> = CARD_WRITE_ALLOWED_HOSTS,
): boolean {
  const { host } = assistantIdentityOf(clientId);
  const unbracketed = host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host;
  return allowlist.has(unbracketed);
}

export type ApprovalAction = 'add' | 'change';
export type ApprovalWriteMode = 'skip' | 'add_days' | 'replace';

export interface ApprovedMarkItem {
  readonly huntId: number;
  readonly locationName: string;
  readonly status: 'going' | 'interested';
  /** Null means the whole hunt. */
  readonly days: readonly DayRange[] | null;
  readonly mode: ApprovalWriteMode;
}

export interface AssistantMarkSnapshot {
  readonly huntId: number;
  readonly locationName: string;
  readonly status: HuntMark | null;
  readonly days: readonly DayRange[] | null;
}

export function canonicalizeApprovedItem(item: ApprovedMarkItem): string {
  const normalizedDays =
    item.days === null ? null : [...item.days].sort((a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to));
  return JSON.stringify({
    huntId: item.huntId,
    locationName: item.locationName.trim().toLowerCase(),
    status: item.status,
    days: normalizedDays,
    mode: item.mode,
  });
}

export function hashApprovalItems(items: readonly ApprovedMarkItem[]): string {
  const sorted = items.map(canonicalizeApprovedItem).sort();
  return createHash('sha256').update(sorted.join('\n'), 'utf8').digest('hex');
}

export function hashOpaqueToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

export const UnlinkAssistantBodySchema = z.object({
  client_id: z.string().trim().min(1).max(2048),
});

export const AssistantChangeIdParamSchema = z.object({
  changeId: z.coerce.number().int().positive(),
});
