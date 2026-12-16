import type { JSX } from 'react';
import classes from './layout.module.css';

/** Target id for the skip-to-main-content link on `<AppShell.Main>`. */
export const MAIN_CONTENT_ID = 'main-content';

/** Keyboard-accessible skip link rendered as the first focusable element in every page shell. */
export function SkipLink(): JSX.Element {
  return (
    <a href={`#${MAIN_CONTENT_ID}`} className={classes.skipLink}>
      Skip to main content
    </a>
  );
}
