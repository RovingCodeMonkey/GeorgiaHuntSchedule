import type { MouseEvent } from 'react';

/**
 * A click on the card itself, not on one of its controls, nor in a menu or popover it opened (React
 * passes those up through the portal, though they aren't inside the card), nor the end of selecting text.
 */
export function isPlainCardClick(event: MouseEvent<HTMLDivElement>): boolean {
  const target = event.target;
  if (!(target instanceof Element) || !event.currentTarget.contains(target)) return false;
  if (target.closest('a, button, input, select, textarea, label, [role="button"]')) return false;
  return !window.getSelection()?.toString();
}
