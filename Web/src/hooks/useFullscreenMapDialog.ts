import { useCallback, useEffect, useRef, useState } from 'react';

/** What the filled window is to a screen reader; nothing while the map has its usual size. */
interface DialogProps {
  readonly role?: 'dialog';
  readonly 'aria-modal'?: true;
  readonly 'aria-label'?: string;
  readonly 'data-map-dialog'?: true;
}

export interface FullscreenMapDialog {
  readonly expanded: boolean;
  /** For the click of the map's own expand button (marked `data-map-expand`), so the focus can go back there. */
  readonly toggle: (event: { readonly currentTarget: HTMLElement }) => void;
  /** Spread on the box around the map, which must also take the full-window class while `expanded`. */
  readonly dialogProps: (label: string) => DialogProps;
}

/**
 * A page's map filling the window as a dialog, and back with its own button or Escape. Meanwhile the page behind it
 * doesn't scroll; afterwards the focus is on the button again.
 */
export function useFullscreenMapDialog(): FullscreenMapDialog {
  const [expanded, setExpanded] = useState(false);
  const button = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!expanded) return;
    const { style } = document.body;
    const overflow = style.overflow;
    style.overflow = 'hidden';
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      // A card or sheet opened over the map takes its own Escape; the map stays as it is.
      const dialog = event.target instanceof Element ? event.target.closest('[role="dialog"]') : null;
      if (dialog && !dialog.hasAttribute('data-map-dialog')) return;
      setExpanded(false);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      style.overflow = overflow;
      window.removeEventListener('keydown', onKey);
      // Turning a tablet can swap the page's layout, and with it the map and its button.
      const shown = button.current?.isConnected
        ? button.current
        : document.querySelector<HTMLElement>('[data-map-expand]');
      shown?.focus({ preventScroll: true });
    };
  }, [expanded]);

  const toggle = useCallback((event: { readonly currentTarget: HTMLElement }) => {
    button.current = event.currentTarget;
    setExpanded((now) => !now);
  }, []);
  const dialogProps = (label: string): DialogProps =>
    expanded ? { role: 'dialog', 'aria-modal': true, 'aria-label': label, 'data-map-dialog': true } : {};

  return { expanded, toggle, dialogProps };
}
