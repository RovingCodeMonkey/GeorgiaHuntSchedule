import { ActionIcon, Button, Center, Group, Loader, Modal, Stack, Text } from '@mantine/core';
import { IconChevronLeft, IconChevronRight, IconDownload } from '@tabler/icons-react';
import { useRef, useState, type JSX, type KeyboardEvent } from 'react';
import { tripClock } from '@ga-hunts/api/trip-events';
import type { TripPhotoDto } from '@ga-hunts/api/rpc';
import classes from './PhotoLightbox.module.css';

/** A photo of the trip with who sent it and when. */
export interface ShownPhoto {
  readonly photo: TripPhotoDto;
  readonly authorName: string;
  readonly at: string;
}

/** One photo large, with the ones before and after it: buttons, or the arrow keys. */
export function PhotoLightbox({
  tripId,
  photos,
  photoId,
  onPhoto,
  onClose,
}: {
  readonly tripId: number;
  /** Every photo there is to look at, oldest first. */
  readonly photos: readonly ShownPhoto[];
  /** The one that is open, or null. One that was removed meanwhile closes it. */
  readonly photoId: number | null;
  readonly onPhoto: (id: number) => void;
  readonly onClose: () => void;
}): JSX.Element {
  const index = photoId === null ? -1 : photos.findIndex((p) => p.photo.id === photoId);
  const shown = photos[index];
  const before = photos[index - 1];
  const after = shown && photos[index + 1];

  const go = (to: ShownPhoto | undefined): void => {
    if (to) onPhoto(to.photo.id);
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'ArrowLeft') go(before);
    if (event.key === 'ArrowRight') go(after);
  };

  return (
    <Modal
      opened={shown !== undefined}
      onClose={onClose}
      title={shown ? `Photo from ${shown.authorName}` : 'Photo'}
      size="lg"
      centered
      onKeyDown={onKeyDown}
    >
      {shown && (
        <Stack gap="sm">
          <Picture key={shown.photo.id} tripId={tripId} shown={shown} />
          {shown.photo.alt && <Text size="sm">{shown.photo.alt}</Text>}
          {photos.length > 1 && (
            <Group justify="center" gap="md">
              {/* Not `disabled` at the ends: the button would lose the focus, and the arrow keys with it. */}
              <ActionIcon
                size={44}
                variant="default"
                aria-label="Photo before"
                aria-disabled={!before}
                data-disabled={!before || undefined}
                onClick={() => {
                  go(before);
                }}
              >
                <IconChevronLeft size={20} />
              </ActionIcon>
              <Text size="sm" role="status">
                {index + 1} of {photos.length}
              </Text>
              <ActionIcon
                size={44}
                variant="default"
                aria-label="Photo after"
                aria-disabled={!after}
                data-disabled={!after || undefined}
                onClick={() => {
                  go(after);
                }}
              >
                <IconChevronRight size={20} />
              </ActionIcon>
            </Group>
          )}
          <Group justify="space-between" align="center">
            <Text size="xs" c="dimmed">
              {shown.authorName} · {tripClock(shown.at, new Date(shown.at))}
            </Text>
            <Button
              component="a"
              href={`/api/trips/${String(tripId)}/photos/${String(shown.photo.id)}?download=1`}
              download={`trip-photo-${String(shown.photo.id)}.jpg`}
              leftSection={<IconDownload size={16} aria-hidden />}
              size="compact-sm"
              mih={44}
            >
              Save
            </Button>
          </Group>
        </Stack>
      )}
    </Modal>
  );
}

/** The photo itself. On a weak signal it can take a while or not come: it says so, in the space the photo will take. */
function Picture({ tripId, shown }: { readonly tripId: number; readonly shown: ShownPhoto }): JSX.Element {
  const { photo, authorName, at } = shown;
  const [state, setState] = useState<'loading' | 'shown' | 'failed'>('loading');
  const [attempt, setAttempt] = useState(0);
  const frame = useRef<HTMLDivElement>(null);
  return (
    <div
      ref={frame}
      tabIndex={-1}
      className={classes.frame}
      style={{ aspectRatio: `${String(photo.width)} / ${String(photo.height)}` }}
    >
      {state !== 'failed' && (
        <img
          key={attempt}
          src={`/api/trips/${String(tripId)}/photos/${String(photo.id)}`}
          alt={photo.alt || `Photo from ${authorName} at ${tripClock(at, new Date(at))}`}
          className={classes.photo}
          onLoad={() => {
            setState('shown');
          }}
          onError={() => {
            setState('failed');
          }}
        />
      )}
      {state === 'loading' && (
        <Center className={classes.over}>
          <Loader role="status" aria-label="Loading the photo" />
        </Center>
      )}
      {state === 'failed' && (
        <Center className={classes.over}>
          <Stack gap="xs" align="center" role="alert">
            <Text size="sm">The photo didn’t load.</Text>
            <Button
              variant="default"
              mih={44}
              onClick={() => {
                // This button goes away: without the focus on something here, the arrow keys would stop working.
                frame.current?.focus();
                setState('loading');
                setAttempt((n) => n + 1);
              }}
            >
              Try again
            </Button>
          </Stack>
        </Center>
      )}
    </div>
  );
}
