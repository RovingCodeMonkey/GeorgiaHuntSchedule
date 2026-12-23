/**
 * Focus after a save from the small calendar: the hunt's bar if it is still there (same first day),
 * else its first bar in the period, else the period's heading. Waits a frame for the bars to redraw.
 */
export function focusPlanBar(huntId: number, from: string): void {
  requestAnimationFrame(() => {
    const exact = document.querySelector<HTMLElement>(`[data-plan-bar="${String(huntId)}|${from}"]`);
    const any = document.querySelector<HTMLElement>(`[data-plan-bar^="${String(huntId)}|"]`);
    const heading = document.querySelector<HTMLElement>('[data-period-heading]');
    (exact ?? any ?? heading)?.focus();
  });
}
