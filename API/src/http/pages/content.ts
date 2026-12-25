/** The words of each public page. Pure: facts in (`services/public-pages.ts`), text and escaped HTML out. */
import {
  ASSISTANT_GUIDE_PATH,
  areaParam,
  areaPath,
  areaTitle,
  assistantGuideTitle,
  harvestPath,
  harvestTitle,
  huntYearLabel,
  searchPath,
  searchTitle,
  seasonPath,
  seasonsPath,
} from '../../domain/addresses.js';
import { monthDay } from '../../domain/day-words.js';
import type { SeasonAnimal } from '../../domain/season-pages.js';
import { seasonName } from '../../domain/season-words.js';
import type { SharePictureText } from '../../domain/share-picture.js';
import type { AreaFacts, PageHunt } from '../../services/public-pages.js';
import { escapeHtml, type PageContent } from './html.js';

/** The state's names: `webName` in addresses, `stateName` in text (`BookletProfile`). */
export interface StateNames {
  readonly webName: string;
  readonly stateName: string;
}

export const siteName = ({ stateName }: StateNames): string => `${stateName} Hunting Seasons`;

export const SITE_PICTURE = '/og/site.png';
const areaPicture = (id: number): string => `/og/area/${String(id)}.png`;

/** In a description and a picture there is room for the first of these only. */
const MAX_COUNTIES = 3;
const MAX_FIRST_DATES = 3;

export const link = (path: string, text: string): string => `<a href="${escapeHtml(path)}">${escapeHtml(text)}</a>`;
export const paragraph = (text: string): string => `<p>${escapeHtml(text)}</p>`;
export const page = (...parts: readonly string[]): string => `<main class="boot-page">${parts.join('\n')}</main>`;

/** What the search page says first while no season is open (`domain/season-words.ts`). */
export interface SeasonNotice {
  readonly heading: string;
  readonly text: string;
}

export function searchContent(
  state: StateNames,
  season: number | null,
  notice: SeasonNotice | null,
  animals: readonly SeasonAnimal[],
): PageContent {
  const { stateName, webName } = state;
  const year = season === null ? '' : ` ${huntYearLabel(season)}`;
  const description =
    `Search${year} hunting season dates for ${stateName}’s WMAs and other public land, and the statewide seasons: ` +
    'by animal, weapon, date, county and distance, on a map or a calendar.';
  return {
    title: searchTitle(stateName, season),
    description,
    path: searchPath(webName),
    picture: SITE_PICTURE,
    body: page(
      `<h1>${escapeHtml(`${stateName} hunting seasons${year}`)}</h1>`,
      ...(notice ? [`<h2>${escapeHtml(notice.heading)}</h2>`, paragraph(notice.text)] : []),
      paragraph(description),
      paragraph(
        `The dates come from the ${stateName} DNR’s booklet of hunting regulations, which is the authority. ` +
          'This site isn’t DNR’s.',
      ),
      `<p>${[
        link(seasonsPath(webName), 'Seasons by animal, and every area'),
        ...animals.map((a) => link(seasonPath(webName, a.key), seasonName(a.word))),
      ].join(', ')}</p>`,
      `<p>${link(harvestPath(webName), `${stateName} WMA harvest results`)}</p>`,
    ),
    data: (siteUrl) => ({
      '@context': 'https://schema.org',
      '@type': 'WebSite',
      name: siteName(state),
      url: `${siteUrl}${searchPath(webName)}`,
    }),
  };
}

export function harvestContent(state: StateNames, seasons: readonly number[]): PageContent {
  const { stateName, webName } = state;
  const [first, last] = [seasons[0], seasons.at(-1)];
  const covered =
    first === undefined || last === undefined
      ? ''
      : first === last
        ? ` for ${huntYearLabel(first)}`
        : ` from ${huntYearLabel(first)} to ${huntYearLabel(last)}`;
  const description =
    `Deer and bear harvest on ${stateName}’s WMAs${covered}: how many hunters checked in and what they took, hunt by ` +
    'hunt, as DNR reported it.';
  return {
    title: harvestTitle(stateName),
    description,
    path: harvestPath(webName),
    picture: SITE_PICTURE,
    body: page(
      `<h1>${escapeHtml(`${stateName} WMA harvest results`)}</h1>`,
      paragraph(description),
      ...(seasons.length === 0 ? [] : [paragraph(`Seasons covered: ${seasons.map(huntYearLabel).join(', ')}.`)]),
      `<p>${link(searchPath(webName), `${stateName} hunting seasons`)}</p>`,
    ),
    data: (siteUrl) => breadcrumbs(siteUrl, state, [[`${stateName} WMA harvest results`, harvestPath(webName)]]),
  };
}

export function areaContent(state: StateNames, area: AreaFacts, animals: readonly SeasonAnimal[]): PageContent {
  const { stateName, webName } = state;
  const path = areaPath(webName, areaParam(area.id, area.name));
  const year = area.season === null ? '' : `${huntYearLabel(area.season)} `;
  const counties = shortCounties(area.counties);
  const where = `${area.name}${counties === null ? '' : ` in ${counties}`}`;
  const dates = firstDates(area.hunts);
  const seasons = area.hunts.filter((h) => h.animal !== null).length;
  return {
    title: areaTitle(area.name, area.season),
    description: `${year}hunt dates for ${where}${dates === null ? '' : `. First dates: ${dates}`}. With a map and the rules for each hunt.`,
    path,
    picture: areaPicture(area.id),
    body: page(
      `<p>${link(searchPath(webName), `${stateName} hunting seasons`)}</p>`,
      `<h1>${escapeHtml(`${area.name} hunting seasons${area.season === null ? '' : ` ${huntYearLabel(area.season)}`}`)}</h1>`,
      ...(area.counties.length === 0 ? [] : [paragraph(`In ${countiesLabel(area.counties)}, ${stateName}.`)]),
      ...(area.hunts.length === 0
        ? [paragraph(`We have no ${year}hunts for this area.`)]
        : [
            paragraph(
              // An entry that is only text is no season.
              (seasons === 0
                ? ''
                : `${String(seasons)} ${seasons === 1 ? 'season' : 'seasons'} in the ${year}hunt year. `) +
                `Read the rules in the ${stateName} DNR’s booklet, which is the authority, before you hunt.`,
            ),
            datesTable(area.hunts),
            ...seasonLinksOf(webName, area.hunts, animals),
          ]),
      `<p>${link(seasonsPath(webName), 'Seasons by animal, and every area')}</p>`,
      `<p>${link(harvestPath(webName), `${stateName} WMA harvest results`)}</p>`,
    ),
    data: (siteUrl) => breadcrumbs(siteUrl, state, [[area.name, path]]),
  };
}

export function assistantGuideContent(state: StateNames, season: number | null): PageContent {
  const { stateName, webName } = state;
  const year = season === null ? '' : ` ${huntYearLabel(season)}`;
  const description =
    `Connect Claude, ChatGPT or another AI assistant to ${stateName} Hunting Seasons${year} ` +
    'to build a hunt plan around your dates, then review and save it here.';
  return {
    title: assistantGuideTitle(stateName),
    description,
    path: ASSISTANT_GUIDE_PATH,
    picture: SITE_PICTURE,
    body: page(
      '<h1>Plan your season with an AI assistant</h1>',
      paragraph(description),
      `<p>${link(searchPath(webName), `${stateName} hunting seasons`)}</p>`,
    ),
    data: (siteUrl) => breadcrumbs(siteUrl, state, [['Plan with an AI assistant', ASSISTANT_GUIDE_PATH]]),
  };
}

export function areaPictureText(area: AreaFacts): SharePictureText {
  const counties = shortCounties(area.counties);
  return {
    title: area.name,
    lines: [
      area.season === null ? 'Hunting seasons' : `${huntYearLabel(area.season)} hunting seasons`,
      ...(counties === null ? [] : [counties]),
    ],
  };
}

export function sitePictureText(state: StateNames, season: number | null): SharePictureText {
  return { title: siteName(state), lines: [`${season === null ? '' : `${huntYearLabel(season)}: `}map and dates`] };
}

/** The season pages of the animals hunted here. */
function seasonLinksOf(webName: string, hunts: readonly PageHunt[], animals: readonly SeasonAnimal[]): string[] {
  const here = new Set(hunts.map((h) => h.animal));
  const links = animals
    .filter((a) => a.animals.some((name) => here.has(name)))
    .map((a) => link(seasonPath(webName, a.key), seasonName(a.word)));
  return links.length === 0 ? [] : [`<p>Statewide dates and other areas: ${links.join(', ')}.</p>`];
}

function datesTable(hunts: readonly PageHunt[]): string {
  const cell = (text: string): string => `<td>${escapeHtml(text)}</td>`;
  // One row for each hunt, never merged: the same dates can have other rules.
  const rows = hunts.map((h) => {
    const hunt = [h.animal ?? 'All hunting', ...(h.weapon === null ? [] : [h.weapon])].join(' · ');
    const details = [...(h.place === null ? [] : [h.place]), ...h.rules, ...(h.notes === '' ? [] : [h.notes])].join(
      '; ',
    );
    return `<tr>${cell(hunt)}${cell(h.dates)}${cell(details)}</tr>`;
  });
  return `<table><thead><tr><th>Hunt</th><th>Dates</th><th>Details</th></tr></thead><tbody>\n${rows.join('\n')}\n</tbody></table>`;
}

/**
 * "deer archery Sep 12, turkey Apr 3": each animal's first hunt with dates that anyone may join, in date order; null
 * without any. A youth hunt's date would read as everyone's.
 */
function firstDates(hunts: readonly PageHunt[]): string | null {
  const first = new Map<string, string>();
  for (const { animal, weapon, start, forEveryone } of hunts) {
    if (animal === null || start === null || !forEveryone || first.has(animal)) continue;
    first.set(
      animal,
      `${[animal, weapon]
        .filter((w) => w !== null)
        .join(' ')
        .toLowerCase()} ${monthDay(start)}`,
    );
  }
  return first.size === 0 ? null : [...first.values()].slice(0, MAX_FIRST_DATES).join(', ');
}

/** The search page, then `pages` in order. */
export function breadcrumbs(
  siteUrl: string,
  state: StateNames,
  pages: readonly (readonly [name: string, path: string])[],
): object {
  const item = (position: number, itemName: string, itemPath: string): object => ({
    '@type': 'ListItem',
    position,
    name: itemName,
    item: `${siteUrl}${itemPath}`,
  });
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      item(1, siteName(state), searchPath(state.webName)),
      ...pages.map(([name, path], i) => item(i + 2, name, path)),
    ],
  };
}

/** "Jasper County", "Jasper and Jones counties", "Jasper, Jones and Putnam counties". */
function countiesLabel(counties: readonly string[]): string {
  const last = counties.at(-1) ?? '';
  return counties.length === 1 ? `${last} County` : `${counties.slice(0, -1).join(', ')} and ${last} counties`;
}

/** The counties, or how many when they are many ("18 counties"); null for none. */
function shortCounties(counties: readonly string[]): string | null {
  if (counties.length === 0) return null;
  return counties.length > MAX_COUNTIES ? `${String(counties.length)} counties` : countiesLabel(counties);
}
