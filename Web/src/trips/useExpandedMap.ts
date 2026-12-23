import { useCallback, useEffect, useState } from 'react';

/** The trip map filling the window, and back: its own button, or Escape. */
export function useExpandedMap(): { readonly expanded: boolean; readonly toggle: () => void } {
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    if (!expanded) return;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setExpanded(false);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [expanded]);
  const toggle = useCallback(() => {
    setExpanded((v) => !v);
  }, []);
  return { expanded, toggle };
}
