/** Small, pure helpers for showing people. */

/** One or two letters for a person: the first letters of their first two words, else of the fallback. */
export function initials(name: string, fallback = ''): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const letters = words.length > 0 ? words.slice(0, 2).map((w) => w[0]) : [fallback[0] ?? '?'];
  return letters.join('').toUpperCase();
}

/** "+14045551234" → "(404) 555-1234"; anything else as given (null → ""). */
export function phoneLabel(phone: string | null): string {
  const digits = /^\+1(\d{3})(\d{3})(\d{4})$/.exec(phone ?? '');
  return digits ? `(${digits[1] ?? ''}) ${digits[2] ?? ''}-${digits[3] ?? ''}` : (phone ?? '');
}
