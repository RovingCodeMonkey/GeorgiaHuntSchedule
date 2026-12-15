import { Paper, Stack, Text } from '@mantine/core';
import type { JSX } from 'react';
import type { LandBookletDto } from '../../api/client';
import { bookletName, ownPages, pagesLabel } from '../../booklet/excerpt';
import { BookletExcerpt } from '../booklet/BookletExcerpt';

/**
 * The area page's Notes tab: every booklet listing the land's hunts of the year come from, whole and in
 * booklet order (sub-areas listed under other names each show theirs), directions included.
 */
export function AreaBooklet({ booklet }: { readonly booklet: LandBookletDto }): JSX.Element {
  const pages = pagesLabel(booklet.excerpts.flatMap((e) => ownPages(e.body)));
  return (
    <Stack gap="sm">
      <Text size="sm" c="dimmed">
        As printed in the {bookletName(booklet.season)} of hunting regulations{pages ? `, ${pages}` : ''}. The booklet
        is the authority; each hunt&apos;s own line is marked under its Details.
      </Text>
      {booklet.excerpts.map((excerpt) => (
        <Paper key={excerpt.key} withBorder radius="md" p="sm">
          <Stack gap={4}>
            <Text size="xs" c="dimmed">
              {pagesLabel(ownPages(excerpt.body))?.replace(/^p/, 'P')}
            </Text>
            <BookletExcerpt excerpt={excerpt} size="sm" />
          </Stack>
        </Paper>
      ))}
    </Stack>
  );
}
