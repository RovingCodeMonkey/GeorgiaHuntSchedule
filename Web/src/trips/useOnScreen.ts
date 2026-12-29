import { useDocumentVisibility } from '@mantine/hooks';
import { useEffect, useState, type RefObject } from 'react';

/**
 * Whether someone can see `el`: it is on the screen, above what `cover` hides at the bottom, and the page is in front. False
 * until the browser has said; without the observer (an old browser) it goes by the page alone.
 */
export function useOnScreen(el: HTMLElement | null, cover: RefObject<HTMLElement | null>): boolean {
  const can = typeof IntersectionObserver !== 'undefined';
  const [there, setThere] = useState(!can);
  const inFront = useDocumentVisibility() === 'visible';
  useEffect(() => {
    if (!can || !el) return;
    const observer = new IntersectionObserver(
      (entries) => {
        setThere(entries.at(-1)?.isIntersecting ?? false);
      },
      { rootMargin: `0px 0px -${String(cover.current?.offsetHeight ?? 0)}px 0px` },
    );
    observer.observe(el);
    return () => {
      observer.disconnect();
    };
  }, [can, el, cover]);
  return there && inFront;
}
