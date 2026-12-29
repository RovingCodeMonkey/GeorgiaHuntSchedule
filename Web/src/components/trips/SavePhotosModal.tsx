import { Alert, Button, Group, Loader, Modal, Stack, Text } from '@mantine/core';
import { IconDownload } from '@tabler/icons-react';
import { useEffect, useMemo, useRef, useState, type JSX } from 'react';
import { PHOTO_ZIP_CHUNK_SIZE } from '@ga-hunts/api/photos';
import type { TripPhotoListItemDto, TripPhotosResponse } from '@ga-hunts/api/rpc';
import { tripFetch } from '../../api/client';

export function SavePhotosModal({
  tripId,
  tripName,
  opened,
  onClose,
}: {
  readonly tripId: number;
  readonly tripName: string;
  readonly opened: boolean;
  readonly onClose: () => void;
}): JSX.Element {
  const [photos, setPhotos] = useState<readonly TripPhotoListItemDto[] | null>(null);
  const [loading, setLoading] = useState(false);
  /** Goes up with each "Try again", which loads the list once more. */
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [downloadingPart, setDownloadingPart] = useState<number | null>(null);
  const [progress, setProgress] = useState<{ readonly done: number; readonly total: number } | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!opened) return;
    const controller = new AbortController();
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      setLoading(true);
      setError(null);
    });
    void tripFetch(`/api/trips/${String(tripId)}/photos`, { signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error('Could not load photos');
        return (await res.json()) as TripPhotosResponse;
      })
      .then((data) => {
        if (active) setPhotos(data.photos);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted || !active) return;
        setError(err instanceof Error ? err.message : 'Could not load photos');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
      abortRef.current?.abort();
    };
  }, [opened, tripId, attempt]);

  const chunks = useMemo(() => {
    if (!photos) return [];
    const out: (readonly TripPhotoListItemDto[])[] = [];
    for (let i = 0; i < photos.length; i += PHOTO_ZIP_CHUNK_SIZE) {
      out.push(photos.slice(i, i + PHOTO_ZIP_CHUNK_SIZE));
    }
    return out;
  }, [photos]);

  const startDownload = async (partIndex: number): Promise<void> => {
    const chunk = chunks[partIndex];
    if (!chunk || downloadingPart !== null) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setDownloadingPart(partIndex);
    setProgress({ done: 0, total: chunk.length });
    setError(null);
    try {
      // Lazy-load ZIP builder so it stays out of the initial trip bundle.
      const { downloadPhotoZipChunk } = await import('../../trips/photoZip');
      await downloadPhotoZipChunk(
        tripId,
        tripName,
        chunk,
        partIndex,
        chunks.length,
        (done, total) => {
          setProgress({ done, total });
        },
        controller.signal,
      );
    } catch (err) {
      if (!controller.signal.aborted) {
        setError(err instanceof Error ? err.message : 'Could not save photos');
      }
    } finally {
      abortRef.current = null;
      setDownloadingPart(null);
      setProgress(null);
    }
  };

  return (
    <Modal opened={opened} onClose={onClose} title="Save photos" centered>
      <Stack gap="sm">
        <Text size="sm" c="dimmed">
          Photos are downloaded one by one into a ZIP file on your device so it works reliably on phones.
        </Text>
        {error && (
          <Alert color="red" variant="light">
            <Stack gap="xs" align="flex-start">
              <Text size="sm">{error}</Text>
              {photos === null && !loading && (
                <Button
                  variant="default"
                  mih={44}
                  onClick={() => {
                    setAttempt((n) => n + 1);
                  }}
                >
                  Try again
                </Button>
              )}
            </Stack>
          </Alert>
        )}
        {loading && (
          <Group gap="xs">
            <Loader size="sm" />
            <Text size="sm">Loading photo list…</Text>
          </Group>
        )}
        {!loading && photos?.length === 0 && (
          <Text size="sm" c="dimmed">
            There are no photos left to save.
          </Text>
        )}
        {!loading && photos !== null && photos.length > 0 && (
          <Stack gap="xs">
            <Text size="sm">
              {String(photos.length)} {photos.length === 1 ? 'photo' : 'photos'}
              {chunks.length > 1 ? `, split into ${String(chunks.length)} ZIP files` : ''}.
            </Text>
            {progress && downloadingPart !== null && (
              <Text size="sm" fw={500} role="status">
                Saving {String(progress.done)} of {String(progress.total)}…
              </Text>
            )}
            {chunks.map((chunk, index) => {
              const startNum = index * PHOTO_ZIP_CHUNK_SIZE + 1;
              const endNum = startNum + chunk.length - 1;
              const label =
                chunks.length === 1
                  ? `Download ZIP (${String(chunk.length)} ${chunk.length === 1 ? 'photo' : 'photos'})`
                  : `Part ${String(index + 1)} of ${String(chunks.length)} (photos ${String(startNum)}–${String(endNum)})`;
              return (
                <Button
                  key={index}
                  leftSection={<IconDownload size={16} aria-hidden />}
                  loading={downloadingPart === index}
                  disabled={downloadingPart !== null && downloadingPart !== index}
                  onClick={() => {
                    void startDownload(index);
                  }}
                >
                  {label}
                </Button>
              );
            })}
          </Stack>
        )}
      </Stack>
    </Modal>
  );
}
