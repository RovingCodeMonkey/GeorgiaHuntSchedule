import { renderHook } from '@testing-library/react';
import { expect, it } from 'vitest';
import { SITE_TITLE, useWholeTitle } from '../../src/hooks/useDocumentTitle';

it("keeps the server's title until the page knows its own, and the site's name after it", () => {
  document.title = 'Cedar Creek WMA Hunting Seasons 2026–27';
  const { rerender, unmount } = renderHook(
    ({ title }: { readonly title: string | null }) => {
      useWholeTitle(title);
    },
    { initialProps: { title: null as string | null } },
  );
  expect(document.title).toBe('Cedar Creek WMA Hunting Seasons 2026–27');
  rerender({ title: 'Cedar Creek WMA Hunting Seasons 2025–26' });
  expect(document.title).toBe('Cedar Creek WMA Hunting Seasons 2025–26');
  unmount();
  expect(document.title).toBe(SITE_TITLE);
});
