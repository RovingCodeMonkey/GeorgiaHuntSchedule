import { useEffect, useRef, type PointerEvent } from 'react';

/** The pointer handlers a card spreads on its root to preview its land on the map beside the list. */
export interface MapPreviewHandlers {
  readonly onPointerEnter?: (event: PointerEvent) => void;
  readonly onPointerLeave?: (event: PointerEvent) => void;
}

/**
 * While a mouse rests on a card, `onPreview(true)`; when it leaves (or the card goes away under it, as
 * on a new page of results), `onPreview(false)`. Touch and pen don't preview: a tap is a click, and a
 * finger has no hover. Without `onPreview` (no map beside the list) the card gets no handlers.
 */
export function useMapPreview(onPreview: ((on: boolean) => void) | undefined): MapPreviewHandlers {
  const previewing = useRef(false);
  const latest = useRef(onPreview);
  useEffect(() => {
    latest.current = onPreview;
  });
  useEffect(
    () => () => {
      if (previewing.current) latest.current?.(false);
    },
    [],
  );
  if (!onPreview) return {};
  return {
    onPointerEnter: (event) => {
      if (event.pointerType !== 'mouse') return;
      previewing.current = true;
      onPreview(true);
    },
    onPointerLeave: (event) => {
      if (event.pointerType !== 'mouse' || !previewing.current) return;
      previewing.current = false;
      onPreview(false);
    },
  };
}
