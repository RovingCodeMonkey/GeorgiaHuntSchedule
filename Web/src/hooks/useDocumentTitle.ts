import { useEffect } from 'react';

/** The site's name: index.html's title, and every page title's suffix. */
export const SITE_TITLE = 'Georgia Hunting Seasons';

/** "Cedar Creek WMA · Georgia Hunting Seasons"; the site's name alone for null or empty. */
export function documentTitle(page: string | null): string {
  return page ? `${page} · ${SITE_TITLE}` : SITE_TITLE;
}

/**
 * Names the browser tab (and bookmarks, history, shared-link previews) after the page. Null (or a
 * title still loading) leaves the site's name. Leaving the page puts the site's name back.
 */
export function useDocumentTitle(page: string | null): void {
  useWholeTitle(documentTitle(page));
}

/**
 * For a public page: its title as search results show it (`searchTitle`, `harvestTitle` and `areaTitle` in
 * `@ga-hunts/api/addresses`), the same as the server wrote into the page. Null while the data it needs loads: the
 * server's title then stays, instead of giving way to a lesser one.
 */
export function useWholeTitle(title: string | null): void {
  useEffect(() => {
    if (title !== null) document.title = title;
  }, [title]);
  useEffect(
    () => () => {
      document.title = SITE_TITLE;
    },
    [],
  );
}
