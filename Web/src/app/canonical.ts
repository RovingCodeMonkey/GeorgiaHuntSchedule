/**
 * Takes the server's canonical address (`API/src/http/pages/html.ts`) out of the page at the first tap or key. It is for
 * search engines, which never touch the page. A browser's own Share button sends it instead of the address bar's, which
 * would lose the filters, or name a page the person has since left.
 */
export function dropCanonicalOnUse(): void {
  const drop = (): void => {
    document.querySelector('link[rel="canonical"]')?.remove();
    window.removeEventListener('pointerdown', drop);
    window.removeEventListener('keydown', drop);
  };
  window.addEventListener('pointerdown', drop);
  window.addEventListener('keydown', drop);
}
