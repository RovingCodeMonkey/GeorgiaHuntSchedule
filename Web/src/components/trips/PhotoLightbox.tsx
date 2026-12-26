import { Button, Group, Modal, Stack, Text } from '@mantine/core';
import { IconDownload } from '@tabler/icons-react';
import type { JSX } from 'react';
import { tripClock } from '@ga-hunts/api/trip-events';
import type { TripPhotoDto } from '@ga-hunts/api/rpc';

export function PhotoLightbox({
  tripId,
  photo,
  authorName,
  at,
  onClose,
}: {
  readonly tripId: number;
  readonly photo: TripPhotoDto | null;
  readonly authorName: string;
  readonly at: string;
  readonly onClose: () => void;
}): JSX.Element {
  return (
    <Modal
      opened={photo !== null}
      onClose={onClose}
      title={photo ? `Photo from ${authorName}` : 'Photo'}
      size="lg"
      centered
    >
      {photo && (
        <Stack gap="sm">
          <img
            src={`/api/trips/${String(tripId)}/photos/${String(photo.id)}`}
            alt={photo.alt || `Photo from ${authorName} at ${tripClock(at, new Date(at))}`}
            style={{
              width: '100%',
              maxHeight: '70vh',
              objectFit: 'contain',
              borderRadius: 'var(--mantine-radius-md)',
              background: 'var(--mantine-color-dark-8)',
            }}
          />
          {photo.alt && <Text size="sm">{photo.alt}</Text>}
          <Group justify="space-between" align="center">
            <Text size="xs" c="dimmed">
              {authorName} · {tripClock(at, new Date(at))}
            </Text>
            <Button
              component="a"
              href={`/api/trips/${String(tripId)}/photos/${String(photo.id)}?download=1`}
              download={`trip-photo-${String(photo.id)}.jpg`}
              leftSection={<IconDownload size={16} aria-hidden />}
              size="compact-sm"
              mih={36}
            >
              Save
            </Button>
          </Group>
        </Stack>
      )}
    </Modal>
  );
}
