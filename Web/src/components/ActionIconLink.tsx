import { ActionIcon, type ActionIconProps } from '@mantine/core';
import { createLink } from '@tanstack/react-router';
import { forwardRef, type ComponentPropsWithoutRef } from 'react';

const MantineActionIconAnchor = forwardRef<HTMLAnchorElement, ActionIconProps & ComponentPropsWithoutRef<'a'>>(
  (props, ref) => <ActionIcon component="a" ref={ref} {...props} />,
);
MantineActionIconAnchor.displayName = 'MantineActionIconAnchor';

/** A router link that looks like a Mantine ActionIcon: give it an `aria-label`. */
export const ActionIconLink = createLink(MantineActionIconAnchor);
