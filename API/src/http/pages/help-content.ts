/**
 * The Help and FAQ page as HTML. Its words are `domain/help-page.ts`, which the Web shows too; the icons and pictures are
 * the app's alone. Every section and question carries its id, so a link to one works before the app has loaded.
 */
import { HELP_PATH, searchPath } from '../../domain/addresses.js';
import {
  HELP_HEADING,
  HELP_INTRO,
  helpDescription,
  helpSections,
  helpTitle,
  type HelpFacts,
  type HelpText,
} from '../../domain/help-page.js';
import { breadcrumbs, link, page, paragraph, SITE_PICTURE, type StateNames } from './content.js';
import { escapeHtml, type PageContent } from './html.js';

export function helpContent(state: StateNames, facts: HelpFacts): PageContent {
  const sections = helpSections(facts);
  return {
    title: helpTitle(state.stateName),
    description: helpDescription(state.stateName),
    path: HELP_PATH,
    picture: SITE_PICTURE,
    body: page(
      `<h1>${escapeHtml(HELP_HEADING)}</h1>`,
      paragraph(HELP_INTRO),
      `<ul>${sections.map(({ id, title }) => `<li>${link(`#${id}`, title)}</li>`).join('')}</ul>`,
      ...sections.flatMap(({ id, title, text, list, questions }) => [
        `<h2 id="${escapeHtml(id)}">${escapeHtml(title)}</h2>`,
        ...text.map(block),
        ...(list ? [`<ul>${list.map((item) => `<li>${words(item)}</li>`).join('')}</ul>`] : []),
        ...questions.flatMap((q) => [
          `<h3 id="${escapeHtml(q.id)}">${escapeHtml(q.question)}</h3>`,
          ...q.answer.map(block),
        ]),
      ]),
      `<p>${link(searchPath(state.webName), `${state.stateName} hunting seasons`)}</p>`,
    ),
    data: (siteUrl) => breadcrumbs(siteUrl, state, [[HELP_HEADING, HELP_PATH]]),
  };
}

const block = (text: HelpText): string => `<p>${words(text)}</p>`;

function words(text: HelpText): string {
  if (typeof text === 'string') return escapeHtml(text);
  return text
    .map((part) => {
      if (typeof part === 'string') return escapeHtml(part);
      if ('term' in part) return `<strong>${escapeHtml(part.term)}</strong>`;
      return link('page' in part ? part.page : 'part' in part ? `#${part.part}` : part.href, part.text);
    })
    .join('');
}
