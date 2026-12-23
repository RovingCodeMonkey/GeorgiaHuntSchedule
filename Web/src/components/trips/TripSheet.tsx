import { Box, Drawer, Group, Modal, ScrollArea } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import type { JSX, ReactNode } from 'react';

/**
 * The site's sheet: a drawer from the bottom on phones, a dialog from 48em. Its buttons (`footer`) stay in view
 * while the fields scroll.
 */
export function TripSheet({
  opened = true,
  title,
  onClose,
  footer,
  children,
  size = 'md',
}: {
  readonly opened?: boolean;
  readonly title: string;
  readonly onClose: () => void;
  readonly footer?: ReactNode;
  readonly children: ReactNode;
  readonly size?: 'sm' | 'md' | 'lg';
}): JSX.Element {
  const phone = useMediaQuery('(max-width: 48em)', true, { getInitialValueInEffect: false });
  const body = (
    <>
      <ScrollArea.Autosize mah={phone ? 'calc(92dvh - 140px)' : 'calc(90dvh - 150px)'} type="auto" offsetScrollbars>
        <Box pb="xs">{children}</Box>
      </ScrollArea.Autosize>
      {footer && (
        <Group
          justify="flex-end"
          gap="xs"
          pt="sm"
          style={{ borderTop: '1px solid var(--mantine-color-default-border)' }}
        >
          {footer}
        </Group>
      )}
    </>
  );
  return phone ? (
    <Drawer
      opened={opened}
      onClose={onClose}
      title={title}
      position="bottom"
      size="auto"
      styles={{ content: { maxHeight: '92dvh' } }}
      closeButtonProps={{ 'aria-label': 'Close' }}
    >
      {body}
    </Drawer>
  ) : (
    <Modal
      opened={opened}
      onClose={onClose}
      title={title}
      centered
      size={size}
      closeButtonProps={{ 'aria-label': 'Close' }}
    >
      {body}
    </Modal>
  );
}
