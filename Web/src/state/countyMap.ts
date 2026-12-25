/**
 * What the Statewide map shows first, for a link that promises one of its layers ("Rut dates by county"). The map's own
 * choice isn't in the URL, so the link leaves it here and the map takes it once.
 */
let next: string | null = null;

export function openCountyMapWith(choice: string): void {
  next = choice;
}

export function takeCountyMapChoice(): string | null {
  const choice = next;
  next = null;
  return choice;
}
