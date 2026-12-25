import { Menu, type MenuItemProps } from '@mantine/core';
import { createLink } from '@tanstack/react-router';
import { forwardRef, type ComponentPropsWithoutRef } from 'react';

const MantineMenuItemAnchor = forwardRef<HTMLAnchorElement, MenuItemProps & ComponentPropsWithoutRef<'a'>>(
  (props, ref) => <Menu.Item component="a" ref={ref} {...props} />,
);
MantineMenuItemAnchor.displayName = 'MantineMenuItemAnchor';

/** A router link that looks like an item of a Mantine Menu, with the router's typed `to`, `params` and `search`. */
export const MenuItemLink = createLink(MantineMenuItemAnchor);
