import { UnstyledButton, type UnstyledButtonProps } from '@mantine/core';
import { createLink } from '@tanstack/react-router';
import { forwardRef, type ComponentPropsWithoutRef } from 'react';

const MantineCardAnchor = forwardRef<HTMLAnchorElement, UnstyledButtonProps & ComponentPropsWithoutRef<'a'>>(
  (props, ref) => <UnstyledButton component="a" ref={ref} {...props} />,
);
MantineCardAnchor.displayName = 'MantineCardAnchor';

/** A router link with no look of its own (a whole card that opens a page), with the router's typed `to` and `params`. */
export const CardLink = createLink(MantineCardAnchor);
