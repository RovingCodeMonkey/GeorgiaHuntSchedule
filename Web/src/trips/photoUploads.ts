/**
 * Sequential picture-by-picture photo uploader backed by IndexedDB (`phoneStore.ts`).
 * Sends thumb first, then full JPEG via `PUT /api/trips/:id/photos/:photoId`, retrying transient failures
 * on weak signal and resuming on `online` / `visibilitychange`.
 */
import { useEffect, useState } from 'react';
import {
  changePhotoUpload,
  dropPhotoUploads,
  keepPhotoUpload,
  pendingPhotoUploads,
  photoUploadKey,
  type PendingPhotoUpload,
} from './phoneStore';

const RETRY_WAIT_MS = 15_000;
const REQUEST_TIMEOUT_MS = 45_000;

type Listener = (items: readonly PendingPhotoUpload[]) => void;
const listeners = new Set<Listener>();
let activeRun: Promise<void> | null = null;
let onCompleted: ((tripId: number) => void) | null = null;

export function setPhotoUploadCompletedHandler(handler: ((tripId: number) => void) | null): void {
  onCompleted = handler;
}

async function notifyListeners(): Promise<void> {
  const items = await pendingPhotoUploads();
  for (const listener of listeners) listener(items);
}

async function putBlob(url: string, blob: Blob): Promise<'ok' | 'retry' | 'stop' | { readonly refused: string }> {
  try {
    const res = await fetch(url, {
      method: 'PUT',
      headers: { 'Content-Type': 'image/jpeg' },
      body: blob,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (res.ok) return 'ok';
    if (res.status === 408 || res.status === 429 || res.status >= 500) return 'retry';
    if (res.status === 401 || res.status === 403 || res.status === 404) return 'stop';
    const body = (await res.json().catch(() => null)) as { readonly error?: { readonly message?: string } } | null;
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
  };
  await keepPhotoUpload(item);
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

export function flushPhotoUploads(userId?: string): Promise<void> {
  if (activeRun) return activeRun;
  activeRun = (async () => {
    try {
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      const items = (await pendingPhotoUploads()).filter(
        (i) => i.error === null && (userId === undefined || i.userId === userId),
      );
      for (const item of items) {
        const base = `/api/trips/${String(item.tripId)}/photos/${String(item.photoId)}`;
        const thumbRes = await putBlob(`${base}?size=thumb`, item.thumb);
        if (thumbRes === 'retry') {
          await changePhotoUpload(item.key, (p) => ({ ...p, attempts: p.attempts + 1 }));
          continue;
        }
        if (thumbRes === 'stop') {
          await dropPhotoUploads([item.key]);
          continue;
        }
        if (typeof thumbRes === 'object') {
          await changePhotoUpload(item.key, (p) => ({ ...p, error: thumbRes.refused }));
          continue;
        }
        const fullRes = await putBlob(base, item.full);
        if (fullRes === 'ok') {
          await dropPhotoUploads([item.key]);
          onCompleted?.(item.tripId);
        } else if (fullRes === 'stop') {
          await dropPhotoUploads([item.key]);
        } else if (typeof fullRes === 'object') {
          await changePhotoUpload(item.key, (p) => ({ ...p, error: fullRes.refused }));
        } else {
          await changePhotoUpload(item.key, (p) => ({ ...p, attempts: p.attempts + 1 }));
        }
      }
      await notifyListeners();
    } finally {
      activeRun = null;
    }
  })();
  return activeRun;
}

export function usePendingPhotoUploads(tripId: number, userId: string): ReadonlyMap<number, PendingPhotoUpload> {
  const [items, setItems] = useState<readonly PendingPhotoUpload[]>([]);

  useEffect(() => {
    let active = true;
    const listener: Listener = (next) => {
      if (active) setItems(next.filter((i) => i.tripId === tripId && i.userId === userId));
    };
    listeners.add(listener);
    void pendingPhotoUploads().then(listener);

    const kick = (): void => {
      if (document.visibilityState === 'visible') void flushPhotoUploads(userId);
    };
    const timer = setInterval(kick, RETRY_WAIT_MS);
    window.addEventListener('online', kick);
    document.addEventListener('visibilitychange', kick);
    return () => {
      active = false;
      listeners.delete(listener);
      clearInterval(timer);
      window.removeEventListener('online', kick);
      document.removeEventListener('visibilitychange', kick);
    };
  }, [tripId, userId]);

  return new Map(items.map((i) => [i.photoId, i]));
}
