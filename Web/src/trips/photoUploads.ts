/**
 * Sequential picture-by-picture photo uploader backed by IndexedDB (`phoneStore.ts`).
 * Sends thumb first, then full JPEG via `PUT /api/trips/:id/photos/:photoId`. `TripKeeper` tries again on every page, so
 * leaving the conversation doesn't stop one. Signed out, they wait for their user to sign in again.
 */
import { TRIP_USER_HEADER } from '@ga-hunts/api/trip-user';
import { useEffect, useState } from 'react';
import { useUiStore } from '../state/ui';
import {
  changePhotoUpload,
  dropPhotoUploads,
  keepPhotoUpload,
  pendingPhotoUploads,
  photoUploadKey,
  type PendingPhotoUpload,
} from './phoneStore';

const REQUEST_TIMEOUT_MS = 45_000;

type Listener = (items: readonly PendingPhotoUpload[]) => void;
const listeners = new Set<Listener>();
const uploadedListeners = new Set<(tripId: number) => void>();
let activeRun: Promise<void> | null = null;

/** Hears of every photo the site has whole now, by its trip. Returns how to stop. */
export function onPhotoUploaded(listen: (tripId: number) => void): () => void {
  uploadedListeners.add(listen);
  return () => {
    uploadedListeners.delete(listen);
  };
}

async function notifyListeners(): Promise<void> {
  const items = await pendingPhotoUploads();
  for (const listener of listeners) listener(items);
}

/** `signed-out`: nothing goes until its user signs in; someone else may have. `gone`: the message or the trip isn't there for this user any more. */
type Answer = 'ok' | 'retry' | 'signed-out' | 'gone' | { readonly refused: string };

/** `userId`: whose photo it is, for the site to refuse when someone else is signed in here by now. */
async function putBlob(url: string, userId: string, blob: Blob): Promise<Answer> {
  try {
    const res = await fetch(url, {
      method: 'PUT',
      headers: { 'Content-Type': 'image/jpeg', [TRIP_USER_HEADER]: userId },
      body: blob,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (res.ok) return 'ok';
    if (res.status === 408 || res.status === 429 || res.status >= 500) return 'retry';
    if (res.status === 401) return 'signed-out';
    if (res.status === 403 || res.status === 404) return 'gone';
    const body = (await res.json().catch(() => null)) as {
      readonly error?: { readonly code?: string; readonly message?: string };
    } | null;
    // Sent before, and only the answer was lost: the site keeps the first one.
    if (body?.error?.code === 'ALREADY_UPLOADED') return 'ok';
    return { refused: body?.error?.message ?? 'Could not upload photo' };
  } catch {
    return 'retry';
  }
}

export async function queuePhotoUpload(input: {
  readonly userId: string;
  readonly tripId: number;
  readonly photoId: number;
  readonly thumb: Blob;
  readonly full: Blob;
  readonly until: string;
}): Promise<void> {
  const item: PendingPhotoUpload = {
    key: photoUploadKey(input.tripId, input.photoId),
    userId: input.userId,
    tripId: input.tripId,
    photoId: input.photoId,
    thumb: input.thumb,
    full: input.full,
    attempts: 0,
    error: null,
    at: new Date().toISOString(),
    until: input.until,
  };
  await keepPhotoUpload(item);
  // Has every page keep trying (`TripKeeper`).
  useUiStore.getState().setTripsOnPhone(true);
  await notifyListeners();
  void flushPhotoUploads(input.userId);
}

export async function retryPhotoUpload(tripId: number, photoId: number, userId: string): Promise<void> {
  const key = photoUploadKey(tripId, photoId);
  await changePhotoUpload(key, (item) => ({ ...item, error: null }));
  await notifyListeners();
  void flushPhotoUploads(userId);
}

export async function removePendingPhotoUpload(tripId: number, photoId: number): Promise<void> {
  await dropPhotoUploads([photoUploadKey(tripId, photoId)]);
  await notifyListeners();
}

/** Sends one photo, the small one first; false when nothing more can go for now. */
async function sendPhoto(item: PendingPhotoUpload): Promise<boolean> {
  const base = `/api/trips/${String(item.tripId)}/photos/${String(item.photoId)}`;
  const thumb = await putBlob(`${base}?size=thumb`, item.userId, item.thumb);
  const answer = thumb === 'ok' ? await putBlob(base, item.userId, item.full) : thumb;
  if (answer === 'signed-out') return false;
  if (answer === 'retry') await changePhotoUpload(item.key, (p) => ({ ...p, attempts: p.attempts + 1 }));
  else if (typeof answer === 'object') await changePhotoUpload(item.key, (p) => ({ ...p, error: answer.refused }));
  else await dropPhotoUploads([item.key]);
  if (answer === 'ok') for (const listen of uploadedListeners) listen(item.tripId);
  return true;
}

/** Each once, reading the list again after every one: a photo added meanwhile goes too. */
async function sendAll(userId: string): Promise<void> {
  const tried = new Set<string>();
  for (;;) {
    const next = (await pendingPhotoUploads()).find(
      (i) => i.error === null && i.userId === userId && !tried.has(i.key),
    );
    if (!next) return;
    tried.add(next.key);
    const goOn = await sendPhoto(next);
    await notifyListeners();
    if (!goOn) return;
  }
}

/** One page of this browser at a time: while another sends, this one leaves it to that. */
async function alone(run: () => Promise<void>): Promise<void> {
  if (typeof navigator.locks === 'undefined') await run();
  else await navigator.locks.request('ga-hunts-photo-uploads', { ifAvailable: true }, (lock) => (lock ? run() : null));
}

/** Sends this user's waiting photos. */
export function flushPhotoUploads(userId: string): Promise<void> {
  if (!navigator.onLine) return Promise.resolve();
  activeRun ??= alone(() => sendAll(userId)).finally(() => {
    activeRun = null;
  });
  return activeRun;
}

/** This user's photos of one trip that still wait, by photo. */
export function usePendingPhotoUploads(tripId: number, userId: string): ReadonlyMap<number, PendingPhotoUpload> {
  const [items, setItems] = useState<readonly PendingPhotoUpload[]>([]);
  useEffect(() => {
    let active = true;
    const listener: Listener = (next) => {
      if (active) setItems(next.filter((i) => i.tripId === tripId && i.userId === userId));
    };
    listeners.add(listener);
    void pendingPhotoUploads().then(listener);
    return () => {
      active = false;
      listeners.delete(listener);
    };
  }, [tripId, userId]);
  return new Map(items.map((i) => [i.photoId, i]));
}
