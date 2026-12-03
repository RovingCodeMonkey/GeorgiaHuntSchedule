/** Text normalization helpers shared by the parsers. */

/** Upper-cases, unifies apostrophes/dashes and collapses whitespace. */
export function normalizeHeader(text: string): string {
  return text
    .replace(/[’‘]/g, "'")
    .replace(/[–—]/g, '-')
    .replace(/\s*-\s*$/, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
}

/** Stable identity for an area name (used for coverage checks and CSV matching). */
export function areaKey(name: string): string {
  return normalizeHeader(name)
    .replace(/'/g, '') // "CARTER'S" and "CARTERS" are the same area
    .replace(/[^A-Z0-9&]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Joins wrapped header lines, keeping "WMA—" + "WATERFOWL" style breaks readable. */
export function joinHeaderLines(lines: readonly string[]): string {
  return lines
    .map((l) => l.trim())
    .reduce((acc, line) => (acc === '' ? line : /[-–—/]$/.test(acc) ? `${acc} ${line}` : `${acc} ${line}`), '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Title-cases an all-caps name, preserving acronyms and initials:
 * "B. F. GRANT WMA" → "B. F. Grant WMA", "DI-LANE WMA" → "Di-Lane WMA".
 */
export function toTitleCase(text: string, acronyms: readonly string[]): string {
  const keep = new Set(acronyms.map((a) => a.toUpperCase()));
  return text.replace(/[A-Za-z][A-Za-z'’.]*/g, (word, offset: number) => {
    const upper = word.toUpperCase();
    const bare = upper.replace(/[.'’]/g, '');
    if (keep.has(bare)) return upper;
    if (/^([A-Z]\.)+$/.test(upper)) return upper; // initials like "B." or "W.F."
    if (offset > 0 && MINOR_WORDS.has(bare)) return word.toLowerCase();
    if (/^MC[A-Z]{2,}/.test(upper)) return `Mc${upper.charAt(2)}${upper.slice(3).toLowerCase()}`; // McDuffie
    return upper.charAt(0) + upper.slice(1).toLowerCase();
  });
}

const MINOR_WORDS: ReadonlySet<string> = new Set(['OF', 'AND', 'THE', 'AT', 'ON', 'IN', 'FOR', 'TO']);

/** True when the string has letters and no lower-case letters. */
export function isUpperCase(text: string): boolean {
  // Scottish/Irish prefixes keep a lower-case letter in all-caps names ("McDUFFIE", "McENTIRE").
  const stripped = text.replace(/\bMc(?=[A-Z])/g, 'MC');
  // Parentheticals may be mixed case ("FOREST (outside of WMAs)"); judge the text outside them.
  const outside = stripped.replace(/\([^)]*\)/g, ' ');
  const subject = /[A-Za-z]/.test(outside) ? outside : stripped;
  return /[A-Z]/.test(subject) && !/[a-z]/.test(subject);
}

/** Trims stray punctuation from a notes fragment; punctuation-only fragments become "". */
export function cleanNote(text: string): string {
  const cleaned = text
    .replace(/\s+/g, ' ')
    .replace(/\s+([.,;:])/g, '$1') // "weapons ." left after removing a word
    .replace(/^[\s,.;:)\]/-]+|[\s,;:([/-]+$/g, '')
    .trim();
  return /[A-Za-z0-9]/.test(cleaned) ? cleaned : '';
}
