/** Writing text and data into the site's one page, `Web/index.html`. */

const ENTITIES: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/** Text as HTML, safe inside an element and inside a quoted attribute. */
export const escapeHtml = (text: string): string => text.replace(/[&<>"']/g, (char) => ENTITIES[char] ?? char);

export interface PageContent {
  readonly title: string;
  readonly description: string;
  /** The page's own address on the site, without a query. */
  readonly path: string;
  /** Under `/og/`; null: no picture. */
  readonly picture: string | null;
  /** HTML under the header strip: already escaped. */
  readonly body: string;
  /** Structured data, given the site's address (its links must be whole). */
  readonly data: (siteUrl: string) => object;
}

/** Where `Web/index.html` takes a page's own tags and text. */
export const HEAD_MARK = '<!--page-head-->';
export const BODY_MARK = '<!--page-body-->';

/**
 * The page with its own title, description, text and tags. What needs a whole address (the canonical one, pictures,
 * structured data) is left out without `siteUrl`: a site that isn't public.
 */
export function fillPage(template: string, page: PageContent, siteUrl: string | null, siteName: string): string {
  // Functions, as `$` in a replacement text has a meaning of its own.
  return template
    .replace(/<title>[^<]*<\/title>/, () => `<title>${escapeHtml(page.title)}</title>`)
    .replace(
      /<meta name="description" content="[^"]*"\s*\/?>/,
      () => `<meta name="description" content="${escapeHtml(page.description)}" />`,
    )
    .replace(HEAD_MARK, () => headTags(page, siteUrl, siteName).join('\n    '))
    .replace(BODY_MARK, () => page.body);
}

function headTags(page: PageContent, siteUrl: string | null, siteName: string): string[] {
  const og = (property: string, content: string): string =>
    `<meta property="og:${property}" content="${escapeHtml(content)}" />`;
  const tags = [
    og('type', 'website'),
    og('site_name', siteName),
    og('title', page.title),
    og('description', page.description),
  ];
  const picture = siteUrl !== null && page.picture !== null ? `${siteUrl}${page.picture}` : null;
  // X takes the title, description and picture from the og: tags.
  tags.push(`<meta name="twitter:card" content="${picture === null ? 'summary' : 'summary_large_image'}" />`);
  if (picture !== null) tags.push(og('image', picture), og('image:width', '1200'), og('image:height', '630'));
  if (siteUrl === null) return tags;
  const address = `${siteUrl}${page.path}`;
  return [
    ...tags,
    `<link rel="canonical" href="${escapeHtml(address)}" />`,
    og('url', address),
    // "</script>" in a name would end the block: JSON may write "<" as an escape.
    `<script type="application/ld+json">${JSON.stringify(page.data(siteUrl)).replace(/</g, '\\u003c')}</script>`,
  ];
}
