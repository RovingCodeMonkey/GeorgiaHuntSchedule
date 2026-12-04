import { Avatar, type AvatarProps } from '@mantine/core';
import type { JSX } from 'react';
import { initials } from '../friends/people';

/**
 * A person's round avatar: their sign-in provider's photo when there is one, else coloured
 * initials (the colour follows the name, so a person looks the same everywhere).
 */
export function UserAvatar({
  name,
  image,
  fallback,
  ...props
}: {
  readonly name: string;
  readonly image?: string | null;
  /** Used for initials when the name is blank (an email address, for example). */
  readonly fallback?: string;
} & Omit<AvatarProps, 'name' | 'src' | 'children'>): JSX.Element {
  return (
    <Avatar
      radius="xl"
      color="initials"
      name={name}
      src={image ?? null}
      {...(image && { alt: name })}
      imageProps={{ referrerPolicy: 'no-referrer' }}
      {...props}
    >
      {initials(name, fallback)}
    </Avatar>
  );
}
