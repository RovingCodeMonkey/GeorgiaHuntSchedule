import { Anchor, Text } from '@mantine/core';
import type { JSX } from 'react';
import { useAllFilterOptions } from '../api/queries';

/** Where people read dates: the site isn't DNR's, and the booklet decides. */
export function OfficialNote(): JSX.Element {
  return (
    <Text size="xs" c="dimmed">
      Not a Georgia DNR site. Check the{' '}
      <Anchor
        href={useAllFilterOptions().data?.regulations.url}
        target="_blank"
        rel="noreferrer"
        inherit
        underline="always"
      >
        official regulations
      </Anchor>{' '}
      before you hunt.
    </Text>
  );
}
