import { useCallback, useEffect, useRef, type RefObject } from 'react';

/**
 * Keeps `--map-corner-inset` on the map's wrapper at the height of MapLibre's bottom-right controls
 * (the attribution, and the scale above it), so the legend can sit just above them. The compact
 * attribution opens expanded over two or three lines on a phone and shrinks to its button once the
 * map moves; the legend follows it down.
 *
 * Give `root` to the element holding the map and the legend, and call `track` from the map's
 * `onLoad` with its container.
 */
export function useCornerInset(): {
  readonly root: RefObject<HTMLDivElement | null>;
  readonly track: (container: HTMLElement) => void;
} {
  const root = useRef<HTMLDivElement>(null);
  const observer = useRef<ResizeObserver | null>(null);

  const track = useCallback((container: HTMLElement) => {
    const corner = container.querySelector('.maplibregl-ctrl-bottom-right');
    if (!corner) return;
    observer.current?.disconnect();
    const update = (): void => {
      root.current?.style.setProperty(
        '--map-corner-inset',
        `${String(Math.ceil(corner.getBoundingClientRect().height))}px`,
      );
    };
    update();
    observer.current = new ResizeObserver(update);
    observer.current.observe(corner);
  }, []);

  useEffect(
    () => () => {
      observer.current?.disconnect();
    },
    [],
  );

  return { root, track };
}
