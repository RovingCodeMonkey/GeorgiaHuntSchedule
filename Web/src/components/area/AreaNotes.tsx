import { Paper, Stack, Text } from '@mantine/core';
import type { JSX } from 'react';
import type { HuntDto } from '../../api/client';
import { bookletNotes, bookletPages, bookletPagesLabel } from '../../area/seasons';

/** The booklet's notes for the land's hunts (bag limits and such), each once, and where to read them. */
export function AreaNotes({ hunts }: { readonly hunts: readonly HuntDto[] }): JSX.Element {
  const notes = bookletNotes(hunts);
  const pages = bookletPagesLabel(bookletPages(hunts));
  return (
    <Stack gap="sm">
      {pages && (
        <Text size="sm" c="dimmed">
          From the hunting regulations booklet, {pages.charAt(0).toLowerCase() + pages.slice(1)}. Each hunt's own
          booklet text is under its Details.
        </Text>
      )}
      {notes.length === 0 ? (
        <Text size="sm" c="dimmed">
          The booklet has no notes for this area&apos;s hunts this year.
        </Text>
      ) : (
        notes.map((note) => (
          <Paper key={note.text} withBorder radius="md" p="sm">
            <Text size="xs" fw={600} c="dimmed">
              {note.hunts.join(', ')}
            </Text>
            <Text size="sm">{note.text}</Text>
          </Paper>
        ))
      )}
    </Stack>
  );
}
