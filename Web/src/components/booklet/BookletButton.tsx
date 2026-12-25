import { ActionIcon, Anchor, Modal, Skeleton, Tooltip } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { IconBook2 } from '@tabler/icons-react';
import { lazy, Suspense, type JSX } from 'react';
import type { HuntDto } from '../../api/client';
import { huntTitle } from '../../search/format';

const HuntSource = lazy(() => import('./HuntSource'));

/**
 * A small "Booklet" button that opens the hunt's booklet listing or table row in a modal; the text
 * loads when it opens. `icon` (desktop table, area page season rows) is an icon with a label for screen
 * readers; `link` (a cluster card's species, where each listing inline would repeat) reads "Booklet text".
 * Nothing for a hunt without an excerpt.
 */
export function BookletButton({
  hunt,
  variant = 'icon',
}: {
  readonly hunt: HuntDto;
  readonly variant?: 'icon' | 'link';
}): JSX.Element | null {
  const [opened, { open, close }] = useDisclosure(false);
  if (!hunt.has_excerpt) return null;
  const name = `${huntTitle(hunt)} at ${hunt.location_name}`;
  return (
    <>
      {variant === 'icon' ? (
        <Tooltip label="Booklet text">
          <ActionIcon variant="subtle" size="sm" color="gray" onClick={open} aria-label={`Booklet text: ${name}`}>
            <IconBook2 size={16} stroke={1.6} />
          </ActionIcon>
        </Tooltip>
      ) : (
        <Anchor component="button" type="button" size="xs" onClick={open} ta="left">
          Booklet text
        </Anchor>
      )}
      <Modal opened={opened} onClose={close} title={name} size="lg">
        <Suspense fallback={<Skeleton h={80} radius="sm" />}>
          <HuntSource hunt={hunt} enabled={opened} size="sm" />
        </Suspense>
      </Modal>
    </>
  );
}
