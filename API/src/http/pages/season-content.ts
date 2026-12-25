/** The words of the season pages, `/hunt/<state>/seasons` and `/hunt/<state>/seasons/<animal>`. Pure, as `content.ts`. */
import { areaParam, areaPath, huntYearLabel, searchPath, seasonPath, seasonsPath } from '../../domain/addresses.js';
import { dateRange } from '../../domain/day-words.js';
import type { SeasonAnimal, SeasonDays, SeasonLine, SeasonPage, ZoneTable } from '../../domain/season-pages.js';
import { plainText } from '../../domain/season-summary.js';
import { seasonName, seasonsTitle, seasonTitle } from '../../domain/season-words.js';
import type { SharePictureText } from '../../domain/share-picture.js';
import type { SeasonPageFacts } from '../../services/season-pages.js';
import { breadcrumbs, link, page, paragraph, SITE_PICTURE, type SeasonNotice, type StateNames } from './content.js';
import { escapeHtml, type PageContent } from './html.js';

/** The animals' pages as a list, without the one it is on. */
export function seasonLinks(state: StateNames, animals: readonly SeasonAnimal[], except?: string): string {
  const items = animals
    .filter((a) => a.key !== except)
    .map((a) => `<li>${link(seasonPath(state.webName, a.key), seasonName(a.word))}</li>`);
  return `<ul>${items.join('')}</ul>`;
}

export function seasonsContent(
  state: StateNames,
  season: number | null,
  animals: readonly SeasonAnimal[],
  areas: readonly { readonly id: number; readonly name: string }[],
): PageContent {
  const { stateName, webName } = state;
  const year = season === null ? '' : ` ${huntYearLabel(season)}`;
  const description =
    `${stateName}’s${year} hunting seasons by animal, with the statewide dates and the dates at each WMA and other ` +
    'public area, and a list of every area.';
  return {
    title: seasonsTitle(stateName, season),
    description,
    path: seasonsPath(webName),
    picture: SITE_PICTURE,
    body: page(
      `<p>${link(searchPath(webName), `${stateName} hunting seasons`)}</p>`,
      `<h1>${escapeHtml(`${stateName} hunting seasons by animal${year}`)}</h1>`,
      paragraph(description),
      seasonLinks(state, animals),
      '<h2>Every area, A to Z</h2>',
      `<ul>${areas.map(({ id, name }) => `<li>${link(areaPath(webName, areaParam(id, name)), name)}</li>`).join('')}</ul>`,
    ),
    data: (siteUrl) => breadcrumbs(siteUrl, state, [['Seasons by animal', seasonsPath(webName)]]),
  };
}

export function seasonContent(
  state: StateNames,
  animal: SeasonAnimal,
  facts: SeasonPage,
  animals: readonly SeasonAnimal[],
  /** Once the hunt year is over. */
  ended: SeasonNotice | null,
): PageContent {
  const { stateName, webName } = state;
  const year = huntYearLabel(facts.season);
  const heading = `${stateName} ${animal.word} season ${year}`;
  const path = seasonPath(webName, animal.key);
  const summary = plainText(ended ? facts.summary.ended : facts.summary.current);
  return {
    title: seasonTitle(stateName, animal.word, facts.season),
    description: `${summary} See the dates at each WMA and other public area.`,
    path,
    picture: `/og/season/${animal.key}.png`,
    body: page(
      `<p>${link(searchPath(webName), `${stateName} hunting seasons`)} › ${link(seasonsPath(webName), 'Seasons')}</p>`,
      `<h1>${escapeHtml(heading)}</h1>`,
      ...(ended ? [`<h2>${escapeHtml(ended.heading)}</h2>`, paragraph(ended.text)] : []),
      paragraph(summary),
      ...(facts.zones ? [`<h2>${escapeHtml(ZONES_HEADING)}</h2>`, zoneTable(facts.zones)] : []),
      ...(facts.statewide.length === 0
        ? []
        : [
            `<h2>${escapeHtml(facts.zones ? OTHER_STATEWIDE_HEADING : STATEWIDE_HEADING)}</h2>`,
            statewideTable(facts.statewide),
          ]),
      `<h2>${escapeHtml(AREAS_HEADING)}</h2>`,
      paragraph(areasNote(animal.word)),
      areasTable(webName, facts),
      '<h2>Other seasons</h2>',
      seasonLinks(state, animals, animal.key),
      paragraph(sourceNote(stateName, facts.season)),
    ),
    data: (siteUrl) =>
      breadcrumbs(siteUrl, state, [
        ['Seasons by animal', seasonsPath(webName)],
        [heading, path],
      ]),
  };
}

export function seasonPictureText(state: StateNames, animal: SeasonAnimal, facts: SeasonPageFacts): SharePictureText {
  return { title: `${state.stateName} ${animal.word} season ${huntYearLabel(facts.season)}`, lines: facts.short };
}

const ZONES_HEADING = 'Dates by zone';
const AREAS_HEADING = 'Dates by area';
const STATEWIDE_HEADING = 'Statewide dates';
const OTHER_STATEWIDE_HEADING = 'Other statewide dates';
const areasNote = (word: string): string =>
  `Public land with ${word} hunting in the booklet, A to Z. Sign-in and other rules are on each area’s page.`;
const sourceNote = (stateName: string, season: number): string =>
  `Dates are from the ${huntYearLabel(season)} ${stateName} DNR booklet. The booklet is the authority: check it before you go.`;

const cell = (html: string): string => `<td>${html}</td>`;
const table = (heads: readonly string[], rows: readonly string[]): string =>
  `<table><thead><tr>${heads.map((h) => `<th>${escapeHtml(h)}</th>`).join('')}</tr></thead><tbody>\n${rows.join('\n')}\n</tbody></table>`;

/** "Sep 12 – Oct 16, 2026 (Quota: 30)". */
function daysText({ from, to, undated, rules, varies }: SeasonDays): string {
  const when = from !== null && to !== null ? dateRange(from, to) : (undated ?? '');
  const said = [...rules, ...(varies ? ['rules differ'] : [])];
  return said.length === 0 ? when : `${when} (${said.join(', ')})`;
}

const daysHtml = (days: readonly SeasonDays[]): string => days.map((d) => escapeHtml(daysText(d))).join('<br>');

const lineName = (line: SeasonLine): string =>
  [line.animal, ...(line.weapon === null ? [] : [line.weapon])].join(' · ');

function zoneTable({ weapons, rows, notes }: ZoneTable): string {
  const body = rows.map(
    (row) =>
      `<tr>${cell([row.zone, ...row.notes].map(escapeHtml).join('<br>'))}` +
      `${row.cells.map((days) => cell(days.length === 0 ? 'Not listed' : daysHtml(days))).join('')}</tr>`,
  );
  return [table(['Zone', ...weapons], body), ...notes.map(paragraph)].join('\n');
}

function statewideTable(lines: readonly SeasonLine[]): string {
  const rows = lines.map(
    (line) =>
      `<tr>${cell(escapeHtml(lineName(line)))}${cell(escapeHtml(line.place === '' ? 'Statewide' : line.place))}` +
      `${cell(daysHtml(line.days))}${cell(line.notes.map(escapeHtml).join('<br>'))}</tr>`,
  );
  return table(['Season', 'Where', 'Dates', 'Details'], rows);
}

function areasTable(webName: string, { areas }: SeasonPage): string {
  const rows = areas.map(({ id, name, counties, lines }) => {
    const area = id === null ? escapeHtml(name) : link(areaPath(webName, areaParam(id, name)), name);
    const dates = lines.map((line) => {
      const what = [lineName(line), ...(line.place === '' ? [] : [line.place])].join(', ');
      return `${escapeHtml(what)}: ${daysHtml(line.days)}`;
    });
    return `<tr>${cell(area)}${cell(escapeHtml(counties.join(', ')))}${cell(dates.join('<br>'))}</tr>`;
  });
  return table(['Area', 'County', 'Dates'], rows);
}
