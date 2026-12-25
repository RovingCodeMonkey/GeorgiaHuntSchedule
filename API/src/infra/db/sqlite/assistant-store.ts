/**
 * SQLite implementation of `AssistantStore` (`domain/stores/assistants.ts`).
 *
 * Uses `writeMark` from `hunt-mark-store.ts` inside transactions so every mark check
 * (date bounds, marks cap, pending-invite withdrawal/narrowing) stays identical to the Web API.
 */
import { randomBytes } from 'node:crypto';
import { and, desc, eq, isNotNull, isNull, lte, or } from 'drizzle-orm';
import {
  APPROVAL_TOKEN_TTL_MS,
  ASSISTANT_CHANGE_RETENTION_DAYS,
  assistantIdentityOf,
  canonicalizeApprovedItem,
  hashApprovalItems,
  hashOpaqueToken,
  type ApprovalAction,
  type ApprovedMarkItem,
  type AssistantMarkSnapshot,
} from '../../../domain/assistants.js';
import { ConflictError, NotFoundError, ValidationError } from '../../../domain/errors.js';
import { fitDays, normalizeDays, sameDays, type DayRange } from '../../../domain/mark-days.js';
import type {
  ActiveAssistantLink,
  AppliedHuntRef,
  ApplyApprovedChangeInput,
  ApplyApprovedChangeResult,
  AssistantStore,
  IssuedApprovalToken,
  IssueApprovalTokenInput,
  LinkedAssistant,
  PrunedAssistantRows,
  UndoChangeResult,
} from '../../../domain/stores/assistants.js';
import {
  oauthAccessToken,
  oauthClient,
  oauthClientAssertion,
  oauthConsent,
  oauthRefreshToken,
  user,
} from './auth-schema.js';
import type { SqliteDb } from './client.js';
import { markDayRows, markKey, writeMark } from './hunt-mark-store.js';
import { settle, type SqliteTx } from './lookups.js';
import { assistantApprovalTokens, assistantChanges, assistantUsage } from './schema/assistants.js';
import { huntMarkDays, huntMarks, hunts } from './schema/index.js';

function parseStringArray(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function summarizeChange(action: ApprovalAction, applied: readonly AppliedHuntRef[]): string {
  const count = applied.length;
  const noun = count === 1 ? 'hunt' : 'hunts';
  if (action === 'add') return `Added ${String(count)} ${noun}`;
  return `Changed ${String(count)} ${noun}`;
}

function markDayRowsByKey(tx: SqliteTx, userId: string, huntId: number): DayRange[] {
  const map = markDayRows(tx, and(eq(huntMarkDays.userId, userId), eq(huntMarkDays.huntId, huntId)));
  return map.get(markKey(userId, huntId)) ?? [];
}

function readCurrentMarkSnapshot(tx: SqliteTx, userId: string, huntId: number): AssistantMarkSnapshot {
  const hunt = tx
    .select({ startDate: hunts.startDate, endDate: hunts.endDate, locationName: hunts.locationName })
    .from(hunts)
    .where(eq(hunts.id, huntId))
    .get();
  const mark = tx
    .select({ status: huntMarks.status })
    .from(huntMarks)
    .where(and(eq(huntMarks.userId, userId), eq(huntMarks.huntId, huntId)))
    .get();
  if (!mark || !hunt) {
    return { huntId, locationName: hunt?.locationName ?? `Hunt ${String(huntId)}`, status: null, days: null };
  }
  const allDays = markDayRowsByKey(tx, userId, huntId);
  return {
    huntId,
    locationName: hunt.locationName,
    status: mark.status,
    days: fitDays(allDays, hunt.startDate, hunt.endDate),
  };
}

function sameSnapshot(current: AssistantMarkSnapshot, expected: AssistantMarkSnapshot): boolean {
  if (current.status !== expected.status) return false;
  if (current.status === null) return true;
  return sameDays(current.days, expected.days);
}

export class SqliteAssistantStore implements AssistantStore {
  constructor(private readonly db: SqliteDb) {}

  hasActiveLink(userId: string, clientId: string): Promise<ActiveAssistantLink> {
    return settle(() => {
      const account = this.db.select({ banned: user.banned }).from(user).where(eq(user.id, userId)).get();
      if (!account || account.banned === true) {
        return { active: false, scopes: [] };
      }
      const consent = this.db
        .select({
          scopes: oauthConsent.scopes,
          clientDisabled: oauthClient.disabled,
        })
        .from(oauthConsent)
        .innerJoin(oauthClient, eq(oauthClient.clientId, oauthConsent.clientId))
        .where(and(eq(oauthConsent.userId, userId), eq(oauthConsent.clientId, clientId)))
        .get();
      if (!consent || consent.clientDisabled === true) {
        return { active: false, scopes: [] };
      }
      return { active: true, scopes: parseStringArray(consent.scopes) };
    });
  }

  touchUsage(userId: string, clientId: string, now: Date = new Date()): Promise<void> {
    const lastUsedAt = now.toISOString();
    return settle(() => {
      this.db
        .insert(assistantUsage)
        .values({ userId, clientId, lastUsedAt })
        .onConflictDoUpdate({
          target: [assistantUsage.userId, assistantUsage.clientId],
          set: { lastUsedAt },
        })
        .run();
    });
  }

  listLinked(userId: string): Promise<LinkedAssistant[]> {
    return settle(() => {
      const consents = this.db
        .select({
          clientId: oauthConsent.clientId,
          name: oauthClient.name,
          scopes: oauthConsent.scopes,
          createdAt: oauthConsent.createdAt,
        })
        .from(oauthConsent)
        .leftJoin(oauthClient, eq(oauthClient.clientId, oauthConsent.clientId))
        .where(eq(oauthConsent.userId, userId))
        .all();

      const usageMap = new Map(
        this.db
          .select({ clientId: assistantUsage.clientId, lastUsedAt: assistantUsage.lastUsedAt })
          .from(assistantUsage)
          .where(eq(assistantUsage.userId, userId))
          .all()
          .map((u) => [u.clientId, u.lastUsedAt]),
      );

      const latestChangeByClient = new Map<
        string,
        { id: number; createdAt: string; undoneAt: string | null; summary: string; itemCount: number }
      >();
      const changes = this.db
        .select({
          id: assistantChanges.id,
          clientId: assistantChanges.clientId,
          createdAt: assistantChanges.createdAt,
          undoneAt: assistantChanges.undoneAt,
          summary: assistantChanges.summary,
          afterJson: assistantChanges.afterJson,
        })
        .from(assistantChanges)
        .where(and(eq(assistantChanges.userId, userId), isNull(assistantChanges.undoneAt)))
        .orderBy(desc(assistantChanges.createdAt), desc(assistantChanges.id))
        .all();

      for (const ch of changes) {
        if (latestChangeByClient.has(ch.clientId)) continue;
        let itemCount = 0;
        try {
          const parsed: unknown = JSON.parse(ch.afterJson);
          if (Array.isArray(parsed)) itemCount = parsed.length;
        } catch {
          itemCount = 0;
        }
        latestChangeByClient.set(ch.clientId, {
          id: ch.id,
          createdAt: ch.createdAt,
          undoneAt: ch.undoneAt,
          summary: ch.summary,
          itemCount,
        });
      }

      return consents.map((c) => {
        const identity = assistantIdentityOf(c.clientId);
        return {
          clientId: c.clientId,
          host: identity.host,
          isLocalhost: identity.isLocalhost,
          name: c.name ?? null,
          scopes: parseStringArray(c.scopes),
          linkedAt: c.createdAt.toISOString(),
          lastUsedAt: usageMap.get(c.clientId) ?? null,
          lastChange: latestChangeByClient.get(c.clientId) ?? null,
        };
      });
    });
  }

  unlink(userId: string, clientId: string): Promise<boolean> {
    return settle(() =>
      this.db.transaction((tx) => {
        const deletedConsents = tx
          .delete(oauthConsent)
          .where(and(eq(oauthConsent.userId, userId), eq(oauthConsent.clientId, clientId)))
          .run().changes;
        tx.delete(oauthAccessToken)
          .where(and(eq(oauthAccessToken.userId, userId), eq(oauthAccessToken.clientId, clientId)))
          .run();
        tx.delete(oauthRefreshToken)
          .where(and(eq(oauthRefreshToken.userId, userId), eq(oauthRefreshToken.clientId, clientId)))
          .run();
        tx.delete(assistantApprovalTokens)
          .where(and(eq(assistantApprovalTokens.userId, userId), eq(assistantApprovalTokens.clientId, clientId)))
          .run();
        tx.delete(assistantUsage)
          .where(and(eq(assistantUsage.userId, userId), eq(assistantUsage.clientId, clientId)))
          .run();
        return deletedConsents > 0;
      }),
    );
  }

  issueApprovalToken(input: IssueApprovalTokenInput): Promise<IssuedApprovalToken> {
    const now = input.now ?? new Date();
    const expiresAt = new Date(now.getTime() + APPROVAL_TOKEN_TTL_MS);
    const token = randomBytes(32).toString('base64url');
    const tokenHash = hashOpaqueToken(token);
    const payloadHash = hashApprovalItems(input.items);
    const allowedItemsJson = JSON.stringify(input.items);

    return settle(() => {
      this.db
        .insert(assistantApprovalTokens)
        .values({
          tokenHash,
          userId: input.userId,
          clientId: input.clientId,
          action: input.action,
          payloadHash,
          allowedItemsJson,
          expiresAt,
          createdAt: now,
        })
        .run();
      return { token, expiresAt };
    });
  }

  applyApprovedChange(input: ApplyApprovedChangeInput): Promise<ApplyApprovedChangeResult> {
    const now = input.now ?? new Date();
    const tokenHash = hashOpaqueToken(input.token);

    return settle(() =>
      this.db.transaction((tx) => {
        if (input.requestedItems.length === 0) {
          throw new ValidationError('Select at least one hunt to save.');
        }
        const seenIds = new Set<number>();
        for (const item of input.requestedItems) {
          if (seenIds.has(item.huntId)) {
            throw new ValidationError('Each hunt may only appear once.');
          }
          seenIds.add(item.huntId);
        }

        const stored = tx
          .select()
          .from(assistantApprovalTokens)
          .where(eq(assistantApprovalTokens.tokenHash, tokenHash))
          .get();

        if (!stored) {
          throw new ConflictError('Approval code is invalid or has already been used.');
        }
        if (stored.expiresAt.getTime() <= now.getTime()) {
          tx.delete(assistantApprovalTokens).where(eq(assistantApprovalTokens.tokenHash, tokenHash)).run();
          throw new ConflictError('Approval code has expired. Show the plan card again to approve.');
        }
        if (stored.userId !== input.userId || stored.clientId !== input.clientId || stored.action !== input.action) {
          throw new ConflictError('Approval code does not match this request.');
        }

        const allowedItems = JSON.parse(stored.allowedItemsJson) as ApprovedMarkItem[];
        const allowedKeys = new Set(allowedItems.map(canonicalizeApprovedItem));
        for (const req of input.requestedItems) {
          if (!allowedKeys.has(canonicalizeApprovedItem(req))) {
            throw new ValidationError('The requested hunts do not match what was shown on the plan card.');
          }
        }

        // Consume atomically (single use).
        const consumed = tx
          .delete(assistantApprovalTokens)
          .where(eq(assistantApprovalTokens.tokenHash, tokenHash))
          .run().changes;
        if (consumed !== 1) {
          throw new ConflictError('Approval code has already been used.');
        }

        const before: AssistantMarkSnapshot[] = [];
        const after: AssistantMarkSnapshot[] = [];
        const applied: AppliedHuntRef[] = [];
        const skipped: AppliedHuntRef[] = [];

        for (const item of input.requestedItems) {
          const prevSnap = readCurrentMarkSnapshot(tx, input.userId, item.huntId);

          if (input.action === 'add' && prevSnap.status !== null) {
            skipped.push({ huntId: item.huntId, locationName: item.locationName });
            continue;
          }

          let nextDays: readonly DayRange[] | null | undefined = item.days;
          if (item.mode === 'add_days' && prevSnap.status === 'going' && item.status === 'going') {
            if (prevSnap.days === null) {
              skipped.push({ huntId: item.huntId, locationName: item.locationName });
              continue;
            }
            if (item.days === null) {
              nextDays = null;
            } else {
              nextDays = normalizeDays([...prevSnap.days, ...item.days]);
              if (sameDays(nextDays, prevSnap.days)) {
                skipped.push({ huntId: item.huntId, locationName: item.locationName });
                continue;
              }
            }
          }

          writeMark(tx, input.userId, item.huntId, item.status, nextDays);
          const nextSnap = readCurrentMarkSnapshot(tx, input.userId, item.huntId);
          before.push(prevSnap);
          after.push(nextSnap);
          applied.push({ huntId: item.huntId, locationName: item.locationName });
        }

        if (applied.length === 0) {
          return { changeId: null, applied: [], skipped, summary: 'No changes needed.' };
        }

        const summary = summarizeChange(input.action, applied);
        const inserted = tx
          .insert(assistantChanges)
          .values({
            userId: input.userId,
            clientId: input.clientId,
            createdAt: now.toISOString(),
            undoneAt: null,
            summary,
            beforeJson: JSON.stringify(before),
            afterJson: JSON.stringify(after),
          })
          .returning({ id: assistantChanges.id })
          .get();

        return {
          changeId: inserted.id,
          applied,
          skipped,
          summary,
        };
      }),
    );
  }

  undoChange(userId: string, changeId: number, now: Date = new Date()): Promise<UndoChangeResult> {
    return this.performUndo(userId, null, changeId, now);
  }

  undoChangeForClient(
    userId: string,
    clientId: string,
    changeId: number,
    now: Date = new Date(),
  ): Promise<UndoChangeResult> {
    return this.performUndo(userId, clientId, changeId, now);
  }

  private performUndo(userId: string, clientId: string | null, changeId: number, now: Date): Promise<UndoChangeResult> {
    return settle(() =>
      this.db.transaction((tx) => {
        const whereClause =
          clientId === null
            ? and(eq(assistantChanges.id, changeId), eq(assistantChanges.userId, userId))
            : and(
                eq(assistantChanges.id, changeId),
                eq(assistantChanges.userId, userId),
                eq(assistantChanges.clientId, clientId),
              );
        const row = tx.select().from(assistantChanges).where(whereClause).get();
        if (!row) throw new NotFoundError('Change not found.');
        if (row.undoneAt !== null) throw new ConflictError('This change has already been undone.');

        const beforeList = JSON.parse(row.beforeJson) as AssistantMarkSnapshot[];
        const afterList = JSON.parse(row.afterJson) as AssistantMarkSnapshot[];
        const reverted: AppliedHuntRef[] = [];
        const skipped: AppliedHuntRef[] = [];

        for (let i = 0; i < afterList.length; i++) {
          const expected = afterList[i];
          const prev = beforeList[i];
          if (!expected || !prev) continue;
          const live = readCurrentMarkSnapshot(tx, userId, expected.huntId);
          if (!sameSnapshot(live, expected)) {
            skipped.push({ huntId: expected.huntId, locationName: expected.locationName });
            continue;
          }
          if (prev.status === null) {
            tx.delete(huntMarks)
              .where(and(eq(huntMarks.userId, userId), eq(huntMarks.huntId, prev.huntId)))
              .run();
          } else {
            writeMark(tx, userId, prev.huntId, prev.status, prev.days);
          }
          reverted.push({ huntId: expected.huntId, locationName: expected.locationName });
        }

        tx.update(assistantChanges).set({ undoneAt: now.toISOString() }).where(eq(assistantChanges.id, changeId)).run();

        return { reverted, skipped };
      }),
    );
  }

  pruneExpired(now: Date): Promise<PrunedAssistantRows> {
    const cutoffIso = new Date(now.getTime() - ASSISTANT_CHANGE_RETENTION_DAYS * 86_400_000).toISOString();
    return settle(() => ({
      accessTokens: this.db
        .delete(oauthAccessToken)
        .where(or(lte(oauthAccessToken.expiresAt, now), isNotNull(oauthAccessToken.revoked)))
        .run().changes,
      refreshTokens: this.db
        .delete(oauthRefreshToken)
        .where(or(lte(oauthRefreshToken.expiresAt, now), isNotNull(oauthRefreshToken.revoked)))
        .run().changes,
      clientAssertions: this.db.delete(oauthClientAssertion).where(lte(oauthClientAssertion.expiresAt, now)).run()
        .changes,
      approvalTokens: this.db.delete(assistantApprovalTokens).where(lte(assistantApprovalTokens.expiresAt, now)).run()
        .changes,
      changes: this.db.delete(assistantChanges).where(lte(assistantChanges.createdAt, cutoffIso)).run().changes,
    }));
  }
}
