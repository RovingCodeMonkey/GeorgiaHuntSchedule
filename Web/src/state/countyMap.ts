/**
 * What the Statewide map shows first, for a link that promises one of its layers ("Rut dates by county"). The map's own
 * choice isn't in the URL, so the link leaves it here for the next map.
 */
let next: string | null = null;

export function openCountyMapWith(choice: string): void {
  next = choice;
}

export const nextCountyMapChoice = (): string | null => next;

/** Called once the map is on screen, never while it renders: React may drop a first render and start again. */
export function forgetCountyMapChoice(): void {
  next = null;
}
