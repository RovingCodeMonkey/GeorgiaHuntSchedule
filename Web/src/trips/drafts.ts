/**
 * What someone began on a trip's conversation and hasn't sent, while the site is open: words, photos, and messages the site
 * didn't take. A look at the plan, or at another page, doesn't lose it. In memory only, and by user, so whoever signs in next
 * on this computer never sees it; signing out empties it.
 */
import { create } from 'zustand';
import type { ShrunkPhoto } from './shrink';

export interface StagedPhoto extends ShrunkPhoto {
  readonly localId: string;
  readonly alt: string;
}

/** A message the site didn't take, whole: trying again sends its words and its photos together. */
export interface FailedMessage {
  readonly client_id: string;
  readonly text: string;
  readonly photos: readonly StagedPhoto[];
  /** Why it didn't go. */
  readonly message: string;
}

export interface Unsent {
  readonly text: string;
  readonly photos: readonly StagedPhoto[];
  readonly failed: readonly FailedMessage[];
}

const NOTHING: Unsent = { text: '', photos: [], failed: [] };

const useDrafts = create<{ readonly byTrip: Readonly<Partial<Record<string, Unsent>>> }>()(() => ({ byTrip: {} }));
const keyOf = (userId: string, tripId: number): string => `${userId}/${String(tripId)}`;

export const useUnsent = (userId: string, tripId: number): Unsent =>
  useDrafts((s) => s.byTrip[keyOf(userId, tripId)] ?? NOTHING);

export function changeUnsent(userId: string, tripId: number, to: (unsent: Unsent) => Partial<Unsent>): void {
  const key = keyOf(userId, tripId);
  useDrafts.setState(({ byTrip }) => {
    const before = byTrip[key] ?? NOTHING;
    return { byTrip: { ...byTrip, [key]: { ...before, ...to(before) } } };
  });
}

/** Signing out: nothing anyone began stays. */
export function dropUnsent(): void {
  useDrafts.setState({ byTrip: {} });
}
