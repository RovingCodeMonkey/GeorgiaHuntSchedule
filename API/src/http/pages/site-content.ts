/** The About, Privacy and Terms pages as HTML. Their words are `domain/site-pages.ts`, which the Web shows too. */
import { searchPath } from '../../domain/addresses.js';
import { otherSitePages, sitePage, type SiteFacts, type SitePagePath, type SiteText } from '../../domain/site-pages.js';
import { breadcrumbs, link, page, paragraph, SITE_PICTURE, type StateNames } from './content.js';
import { escapeHtml, type PageContent } from './html.js';

export function siteContent(state: StateNames, path: SitePagePath, facts: SiteFacts): PageContent {
  const { title, heading, description, intro, sections } = sitePage(path, facts);
  return {
    title,
    description,
    path,
    picture: SITE_PICTURE,
    body: page(
      `<h1>${escapeHtml(heading)}</h1>`,
      ...intro.map(block),
      ...sections.flatMap(({ heading: name, text, list }) => [
        `<h2>${escapeHtml(name)}</h2>`,
        ...text.map(block),
        ...(list ? [`<ul>${list.map((item) => `<li>${words(item)}</li>`).join('')}</ul>`] : []),
      ]),
      `<p>${[
        ...otherSitePages(path).map((other) => link(other.path, other.label)),
        link(searchPath(state.webName), `${state.stateName} hunting seasons`),
      ].join(' · ')}</p>`,
    ),
    data: (siteUrl) => breadcrumbs(siteUrl, state, [[heading, path]]),
  };
}

const block = (text: SiteText): string => (typeof text === 'string' ? paragraph(text) : `<p>${words(text)}</p>`);

function words(text: SiteText): string {
  if (typeof text === 'string') return escapeHtml(text);
  return text
    .map((part) =>
      typeof part === 'string' ? escapeHtml(part) : link('page' in part ? part.page : part.href, part.text),
    )
    .join('');
}
