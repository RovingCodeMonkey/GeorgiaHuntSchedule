/**
 * Storage port for linked AI assistants, approval tokens, undoable change snapshots,
 * and expired OAuth row cleanup.
 */
import type { ApprovalAction, ApprovedMarkItem, AssistantMarkSnapshot } from '../assistants.js';

export interface ActiveAssistantLink {
  readonly active: boolean;
  readonly scopes: readonly string[];
}

export interface AssistantLastChange {
  readonly id: number;
  readonly createdAt: string;
  readonly undoneAt: string | null;
  readonly summary: string;
  readonly itemCount: number;
}

export interface LinkedAssistant {
  readonly clientId: string;
  readonly host: string;
  readonly isLocalhost: boolean;
  readonly name: string | null;
  readonly scopes: readonly string[];
  readonly linkedAt: string;
  readonly lastUsedAt: string | null;
  readonly lastChange: AssistantLastChange | null;
}

export interface IssueApprovalTokenInput {
  readonly userId: string;
  readonly clientId: string;
  readonly action: ApprovalAction;
  readonly items: readonly ApprovedMarkItem[];
  readonly now?: Date;
}

export interface IssuedApprovalToken {
  readonly token: string;
  readonly expiresAt: Date;
}

export interface ApplyApprovedChangeInput {
  readonly token: string;
  readonly userId: string;
  readonly clientId: string;
  readonly action: ApprovalAction;
  readonly requestedItems: readonly ApprovedMarkItem[];
  readonly now?: Date;
}

export interface AppliedHuntRef {
  readonly huntId: number;
  readonly locationName: string;
}

export interface ApplyApprovedChangeResult {
  readonly changeId: number | null;
  readonly applied: readonly AppliedHuntRef[];
  readonly skipped: readonly AppliedHuntRef[];
  readonly summary: string;
}

export interface UndoChangeResult {
  readonly reverted: readonly AppliedHuntRef[];
  readonly skipped: readonly AppliedHuntRef[];
}

export interface PrunedAssistantRows {
  readonly accessTokens: number;
  readonly refreshTokens: number;
  readonly clientAssertions: number;
  readonly approvalTokens: number;
  readonly changes: number;
}

export interface AssistantStore {
  /** Checks live DB state: consent exists, user exists and is not banned, client not disabled. */
  hasActiveLink(userId: string, clientId: string): Promise<ActiveAssistantLink>;
  /** Records last-used timestamp for a linked assistant call. */
  touchUsage(userId: string, clientId: string, now?: Date): Promise<void>;
  /** Lists all linked assistants for a user with last-used time and latest active change. */
  listLinked(userId: string): Promise<LinkedAssistant[]>;
  /** Revokes consent, tokens, pending approval tokens, and usage rows atomically. Returns true if linked. */
  unlink(userId: string, clientId: string): Promise<boolean>;
  /** Stores a hashed single-use 15-minute approval token bound to `(userId, clientId, action, items)`. */
  issueApprovalToken(input: IssueApprovalTokenInput): Promise<IssuedApprovalToken>;
  /** Atomically consumes the approval token, verifies requested subset matches, applies mark writes, and records snapshot. */
  applyApprovedChange(input: ApplyApprovedChangeInput): Promise<ApplyApprovedChangeResult>;
  /** Reverts only marks that still match the snapshot's `after` state; reports skipped marks. */
  undoChange(userId: string, changeId: number, now?: Date): Promise<UndoChangeResult>;
  /** Same as `undoChange`, also enforcing `row.clientId === clientId` (used by plan card Undo). */
  undoChangeForClient(userId: string, clientId: string, changeId: number, now?: Date): Promise<UndoChangeResult>;
  /** Deletes expired/revoked OAuth tokens, assertions, approval tokens, and changes older than 90 days. */
  pruneExpired(now: Date): Promise<PrunedAssistantRows>;
}

export type { AssistantMarkSnapshot };
