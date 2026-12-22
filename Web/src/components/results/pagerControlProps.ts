const CONTROL_NAMES = { first: 'First page', previous: 'Previous page', next: 'Next page', last: 'Last page' } as const;

/** Spoken names for Mantine's `Pagination` arrows, which otherwise read as just "button". */
export function pagerControlProps(control: keyof typeof CONTROL_NAMES): { 'aria-label': string } {
  return { 'aria-label': CONTROL_NAMES[control] };
}
