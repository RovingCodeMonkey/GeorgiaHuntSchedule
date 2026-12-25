/**
 * Stateless, URL-safe codec for `/plan?p=<code>` hunt plan links (`@ga-hunts/api/plan-link`).
 *
 * Works identically in Node and browsers (no `Buffer`). Holds only the version, state code, hunt
 * year, and up to 60 hunt entries (`huntId`, `startDate`, optional `days`, and `mark`). Never holds
 * a location/coordinates, user name, priorities, or free dates.
 */
import { z } from 'zod';
import { DayRangeSchema, type DayRange } from './mark-days.js';

export const PLAN_LINK_VERSION = 1;
export const PLAN_LINK_PREFIX = 'v1.';
export const MAX_PLAN_ITEMS = 60;
export const MAX_PLAN_LINK_LENGTH = 4096;
export const PLAN_STATE_CODES = ['ga'] as const;
export type PlanStateCode = (typeof PLAN_STATE_CODES)[number];

export const PlanLinkItemSchema = z.object({
  huntId: z.number().int().positive(),
  startDate: z.iso.date().nullable(),
  days: z.array(DayRangeSchema).min(1).max(60).nullable(),
  mark: z.enum(['going', 'interested']),
});
export type PlanLinkItem = z.infer<typeof PlanLinkItemSchema>;

export const PlanLinkPayloadSchema = z.object({
  v: z.literal(PLAN_LINK_VERSION),
  s: z.enum(PLAN_STATE_CODES),
  y: z.number().int().min(2000).max(2100),
  items: z
    .array(PlanLinkItemSchema)
    .min(1)
    .max(MAX_PLAN_ITEMS)
    .refine((items) => new Set(items.map((i) => i.huntId)).size === items.length, { error: 'Duplicate hunt id' }),
});

export interface PlanLinkData {
  readonly state: PlanStateCode;
  readonly season: number;
  readonly items: readonly PlanLinkItem[];
}

export type DecodePlanLinkResult =
  | { readonly ok: true; readonly data: PlanLinkData }
  | {
      readonly ok: false;
      readonly reason: 'empty' | 'too_long' | 'bad_version' | 'unknown_state' | 'corrupt' | 'too_many';
    };

/** Compact wire tuple format so 60 hunts fit comfortably inside `MAX_PLAN_LINK_LENGTH`. */
type WireItem = [id: number, start: string | null, mark: 'g' | 'i', days: [string, string][] | null];

interface WirePayload {
  readonly v: number;
  readonly s: string;
  readonly y: number;
  readonly h: WireItem[];
}

function toBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(encoded: string): string | null {
  if (!/^[A-Za-z0-9_-]+$/.test(encoded)) return null;
  const padded = encoded + '='.repeat((4 - (encoded.length % 4)) % 4);
  try {
    const binary = atob(padded.replace(/-/g, '+').replace(/_/g, '/'));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

/** Encodes a plan into a URL-safe string starting with `v1.`. Throws if invalid or over limits. */
export function encodePlanLink(data: PlanLinkData): string {
  const validated = PlanLinkPayloadSchema.parse({
    v: PLAN_LINK_VERSION,
    s: data.state,
    y: data.season,
    items: data.items.map((item) => ({
      huntId: item.huntId,
      startDate: item.startDate,
      days: item.days ? item.days.map((d) => ({ from: d.from, to: d.to })) : null,
      mark: item.mark,
    })),
  });
  const wire: WirePayload = {
    v: validated.v,
    s: validated.s,
    y: validated.y,
    h: validated.items.map((item): WireItem => [
      item.huntId,
      item.startDate,
      item.mark === 'going' ? 'g' : 'i',
      item.days ? item.days.map((d): [string, string] => [d.from, d.to]) : null,
    ]),
  };
  const encoded = `${PLAN_LINK_PREFIX}${toBase64Url(JSON.stringify(wire))}`;
  if (encoded.length > MAX_PLAN_LINK_LENGTH) {
    throw new Error(`Plan link exceeds ${String(MAX_PLAN_LINK_LENGTH)} characters`);
  }
  return encoded;
}

export interface FitPlanLinkResult {
  readonly code: string;
  readonly includedCount: number;
  readonly truncated: boolean;
}

/**
 * Encodes a plan link without throwing when the full list exceeds `MAX_PLAN_LINK_LENGTH`.
 * Drops `'interested'` (quota) items from the end first, then trailing items, until the link fits.
 * Returns `null` only if `items` is empty or even a single item exceeds the length limit.
 */
export function fitPlanLink(data: PlanLinkData): FitPlanLinkResult | null {
  if (data.items.length === 0) return null;
  const originalCount = data.items.length;
  const remaining = data.items.slice(0, MAX_PLAN_ITEMS);
  while (remaining.length > 0) {
    try {
      const code = encodePlanLink({ ...data, items: remaining });
      return { code, includedCount: remaining.length, truncated: remaining.length < originalCount };
    } catch {
      const lastInterested = remaining.findLastIndex((item) => item.mark === 'interested');
      if (lastInterested !== -1) remaining.splice(lastInterested, 1);
      else remaining.pop();
    }
  }
  return null;
}

/** Decodes a `/plan?p=<code>` string strictly, returning a typed error reason for any bad input. */
export function decodePlanLink(code: string | null | undefined): DecodePlanLinkResult {
  if (!code || code.trim() === '') return { ok: false, reason: 'empty' };
  const trimmed = code.trim();
  if (trimmed.length > MAX_PLAN_LINK_LENGTH) return { ok: false, reason: 'too_long' };
  if (!trimmed.startsWith(PLAN_LINK_PREFIX)) return { ok: false, reason: 'bad_version' };

  const rawJson = fromBase64Url(trimmed.slice(PLAN_LINK_PREFIX.length));
  if (rawJson === null) return { ok: false, reason: 'corrupt' };

  let raw: unknown;
  try {
    raw = JSON.parse(rawJson);
  } catch {
    return { ok: false, reason: 'corrupt' };
  }

  if (typeof raw !== 'object' || raw === null) return { ok: false, reason: 'corrupt' };
  const obj = raw as Record<string, unknown>;
  if (obj.v !== PLAN_LINK_VERSION) return { ok: false, reason: 'bad_version' };
  if (typeof obj.s !== 'string' || !(PLAN_STATE_CODES as readonly string[]).includes(obj.s)) {
    return { ok: false, reason: 'unknown_state' };
  }
  if (!Array.isArray(obj.h)) return { ok: false, reason: 'corrupt' };
  if (obj.h.length > MAX_PLAN_ITEMS) return { ok: false, reason: 'too_many' };
  if (obj.h.length === 0) return { ok: false, reason: 'corrupt' };

  const items: PlanLinkItem[] = [];
  for (const row of obj.h) {
    if (!Array.isArray(row) || row.length !== 4) return { ok: false, reason: 'corrupt' };
    const [id, start, mark, rawDays] = row as unknown[];
    if (mark !== 'g' && mark !== 'i') return { ok: false, reason: 'corrupt' };
    let days: DayRange[] | null = null;
    if (rawDays !== null) {
      if (!Array.isArray(rawDays)) return { ok: false, reason: 'corrupt' };
      days = [];
      for (const pair of rawDays) {
        if (!Array.isArray(pair) || pair.length !== 2) return { ok: false, reason: 'corrupt' };
        const [from, to] = pair as unknown[];
        if (typeof from !== 'string' || typeof to !== 'string') return { ok: false, reason: 'corrupt' };
        days.push({ from, to });
      }
    }
    items.push({
      huntId: id as number,
      startDate: start as string | null,
      days,
      mark: mark === 'g' ? 'going' : 'interested',
    });
  }

  const parsed = PlanLinkPayloadSchema.safeParse({
    v: obj.v,
    s: obj.s,
    y: obj.y,
    items,
  });
  if (!parsed.success) return { ok: false, reason: 'corrupt' };
  return {
    ok: true,
    data: {
      state: parsed.data.s,
      season: parsed.data.y,
      items: parsed.data.items,
    },
  };
}
