/**
 * Reading DNR's CWD page (pure): its main text, hashed by the daily check so a changed menu or script
 * doesn't count as news, and the Management Area's counties named in it ("The current CMA includes
 * Atkinson, Lanier, Berrien, Lowndes, Coffee and Cook counties."). What it reads is only a suggestion:
 * staff check the staged list against the page before applying it.
 */

/** Blocks that are never the page's message. */
const SKIPPED_BLOCKS = ['script', 'style', 'noscript', 'template', 'header', 'nav', 'footer', 'svg'] as const;

const ENTITIES: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  rsquo: '’',
  lsquo: '‘',
  rdquo: '”',
  ldquo: '“',
  ndash: '–',
  mdash: '—',
};

/** The page's text without scripts, styles, navigation, header and footer, in single spaces. */
export function mainText(html: string): string {
  let text = html.replace(/<!--[\s\S]*?-->/g, ' ');
  for (const tag of SKIPPED_BLOCKS) {
    text = text.replace(new RegExp(`<${tag}\\b[\\s\\S]*?</${tag}\\s*>`, 'gi'), ' ');
  }
  text = text.replace(/<[^>]*>/g, ' ');
  text = text.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (whole, name: string) => decodeEntity(name) ?? whole);
  return text.replace(/\s+/g, ' ').trim();
}

function decodeEntity(name: string): string | null {
  if (name.startsWith('#x') || name.startsWith('#X')) return safeCodePoint(Number.parseInt(name.slice(2), 16));
  if (name.startsWith('#')) return safeCodePoint(Number.parseInt(name.slice(1), 10));
  return ENTITIES[name.toLowerCase()] ?? null;
}

function safeCodePoint(code: number): string | null {
  return Number.isInteger(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : null;
}

/** A sentence that says what the Management Area is made of. */
const AREA = /\b(CMA|Management Area)\b/i;
const MADE_OF = /\b(includes?|including|consists? of|comprises?|is made up of)\b/i;
const COUNTIES = /\bcount(y|ies)\b/i;

/**
 * The counties the page lists as the Management Area, in the page's spelling of our names: every
 * county named in a sentence that says what the area includes. Empty when no such sentence names
 * one of `names` (the page changed shape: staff read it themselves).
 */
export function cmaCounties(text: string, names: readonly string[]): string[] {
  const sentences = text.split(/(?<=[.!?])\s+/).filter((s) => AREA.test(s) && MADE_OF.test(s) && COUNTIES.test(s));
  const found = new Set<string>();
  for (const sentence of sentences) {
    for (const name of names) {
      // Names are proper nouns in the page's prose: match whole words, capitalised as we spell them.
      const pattern = new RegExp(`(^|[^A-Za-z])${escapeRegExp(name)}([^A-Za-z]|$)`);
      if (pattern.test(sentence)) found.add(name);
    }
  }
  return [...found].sort((a, b) => a.localeCompare(b));
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
