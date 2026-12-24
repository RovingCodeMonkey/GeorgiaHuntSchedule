/** Something a test waits for: `happened` resolves once `now` is called. */
export function once(): { readonly happened: Promise<void>; readonly now: () => void } {
  let now = (): void => undefined;
  const happened = new Promise<void>((resolve) => {
    now = resolve;
  });
  return { happened, now };
}
