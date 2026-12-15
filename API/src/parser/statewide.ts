import type { BookletProfile, SeasonLabelRule } from '../config/profile.js';
import type { ExcerptBox, ExcerptRef, StoredExcerpt, TableExcerptRow } from '../domain/booklet.js';
import type { DraftHunt, LocationType, RawDateRange, SpecificationTag } from '../domain/hunt.js';
import type { PageText } from '../domain/text.js';
import { parseDateList } from './dates.js';
import type { ParseIssue } from './listings.js';
import { extractTables, type ParsedTable, type TableRow } from './table.js';
import { areaKey, cleanNote, normalizeHeader, toTitleCase } from './text.js';

export interface StatewideParseResult {
  readonly hunts: readonly DraftHunt[];
  readonly issues: readonly ParseIssue[];
  readonly tables: number;
  /** Each table as printed, for the booklet excerpt (key `table:<page>:<n>`). */
  readonly excerpts: readonly StoredExcerpt[];
}

/** Whole season year (July 1 – June 30) for "No closed season" rows. */
const YEAR_ROUND: RawDateRange = { start: { month: 7, day: 1 }, end: { month: 6, day: 30 } };

/**
 * Parses statewide and zone season tables (deer zone tables, the big-game /
 * small-game summary, migratory birds, dog-deer counties) into drafts.
 */
export function parseStatewide(pages: readonly PageText[], profile: BookletProfile): StatewideParseResult {
  const hunts: DraftHunt[] = [];
  const issues: ParseIssue[] = [];
  const excerpts: StoredExcerpt[] = [];
  let tableCount = 0;

  for (const page of pages) {
    for (const [n, table] of extractTables(page, profile.statewide.tables).entries()) {
      tableCount++;
      const key = `table:${String(page.page)}:${String(n)}`;
      const before = hunts.length;
      switch (table.spec.name) {
        case 'zone':
        case 'zone-counties':
          hunts.push(...zoneRows(table, profile, key));
          break;
        case 'dog-deer':
          hunts.push(...dogDeerRows(table, key));
          break;
        case 'summary':
        case 'species-limit':
        case 'migratory':
          hunts.push(...speciesRows(table, profile, key));
          break;
        default:
          issues.push({ page: page.page, area: null, message: `unknown table kind ${table.spec.name}`, text: '' });
      }
      if (hunts.length === before) {
        issues.push({
          page: page.page,
          area: null,
          message: 'table produced no seasons',
          text: table.title ?? table.spec.name,
        });
      } else excerpts.push(tableExcerpt(table, key));
    }
  }
  return { hunts, issues, tables: tableCount, excerpts };
}

/** A table as printed: its title, headings, every row's cells (merged cells on each row they cover), notes. */
function tableExcerpt(table: ParsedTable, key: string): StoredExcerpt {
  const { spec } = table;
  const rows = table.rows.map((row, k): TableExcerptRow => {
    const cells = table.headings.map((heading) => {
      if (heading === spec.anchor) return row.anchor;
      const values = row.values[heading];
      if (values) return values.join(' ');
      return row.labels[heading] ?? row.paragraphs[heading] ?? '';
    });
    return { cells: cells.map((c) => c.replace(/\s+/g, ' ').trim()), page: table.page, box: rowBox(table, k) };
  });
  return {
    key,
    page_from: table.page,
    page_to: table.page,
    body: {
      kind: 'table',
      title: table.title,
      headings: [...table.headings],
      rows,
      notes: cleanNote(table.notes),
    },
  };
}

/** A row's band: halfway to the rows above and below (a row's own cells may wrap over several lines). */
function rowBox(table: ParsedTable, k: number): ExcerptBox | null {
  const row = table.rows[k];
  if (!row) return null;
  const above = table.rows[k - 1]?.y;
  const below = table.rows[k + 1]?.y;
  const top = above === undefined ? row.y + 8 : (row.y + above) / 2;
  const bottom = below === undefined ? row.y - 8 : (row.y + below) / 2;
  const round1 = (n: number): number => Math.round(n * 10) / 10;
  return [round1(table.left), round1(bottom), round1(table.right - table.left), round1(top - bottom)];
}

const rowRef = (key: string, row: number): ExcerptRef => ({ key, lines: [row] });

// ---------------------------------------------------------------------------
// Row interpreters
// ---------------------------------------------------------------------------

function zoneRows(table: ParsedTable, profile: BookletProfile, key: string): DraftHunt[] {
  const isCounties = table.spec.name === 'zone-counties';
  const title = cleanTitle(table.title);
  const location = isCounties ? 'Extended Archery Counties' : `Zone ${toTitleCase(title, [])}`;

  return table.rows.flatMap((row, k) => {
    const ending = row.values.ENDING?.join(' ') ?? '';
    const { ranges } = parseDateList(`${row.anchor} - ${ending}`);
    if (ranges.length === 0) return [];
    const equipment = row.labels.EQUIPMENT ?? (isCounties ? 'Archery' : '');
    const rules = matchingRules(equipment, profile);
    const counties = isCounties ? splitCounties(row.paragraphs.COUNTIES ?? '') : [];
    return [
      draft({
        page: table.page,
        locationType: 'County Zone',
        location,
        counties,
        animals: ['Deer'],
        weapon: rules.weapon ?? 'Not Specified',
        ranges,
        tags: [...rules.tags, ...opportunityTags(row.values.OPPORTUNITY?.join(' ') ?? '', profile)],
        notes: table.notes,
        source: `${title}: ${equipment} ${row.anchor} - ${ending} ${row.values.OPPORTUNITY?.join(' ') ?? ''}`,
        excerpt: rowRef(key, k),
      }),
    ];
  });
}

function dogDeerRows(table: ParsedTable, key: string): DraftHunt[] {
  return table.rows.flatMap((row, k) => {
    const { ranges } = parseDateList(row.anchor);
    if (ranges.length === 0) return [];
    const countyText = row.paragraphs.COUNTY ?? '';
    return [
      draft({
        page: table.page,
        locationType: 'County Zone',
        location: 'Dog-Deer Permit Counties',
        counties: splitCounties(countyText),
        animals: ['Deer'],
        weapon: 'Not Specified',
        ranges,
        tags: ['Dog Hunting', 'Either-Sex'],
        notes: `Permit required. ${countyText}`,
        source: `${countyText} | ${row.anchor}`,
        excerpt: rowRef(key, k),
      }),
    ];
  });
}

function speciesRows(table: ParsedTable, profile: BookletProfile, key: string): DraftHunt[] {
  const sw = profile.statewide;
  const out: DraftHunt[] = [];

  for (const [k, row] of table.rows.entries()) {
    const season = row.anchor.replace(/\*/g, '').trim();
    const rules = matchingRules(season, profile);
    if (rules.skip) continue;

    const speciesText = row.labels.SPECIES ?? '';
    const animals = splitSpecies(speciesText, profile);
    if (animals.length === 0) continue;

    const trapping = row.category !== null && sw.trappingCategory.test(row.category);
    const isSmallGame = animals.every((a) => profile.listings.smallGameAnimals.includes(a));
    const defaultWeapon = trapping ? 'Trapping' : isSmallGame ? 'Small Game Weapons' : 'Not Specified';
    // Everything but the dates is limit/restriction text ("LIMITS & RESTRICTIONS", "LIMIT*", "LIMIT").
    const limits = [
      ...Object.values(row.paragraphs),
      ...Object.entries(row.values).flatMap(([column, cells]) => (column === 'DATES' ? [] : cells)),
    ]
      .filter(Boolean)
      .join(' ');
    const zoneName = /^(northern|central|southern) zone/i.test(season) ? `${toTitleCase(season, [])} (Bear)` : null;
    const location = rules.location ?? zoneName ?? 'Statewide';
    const locationType: LocationType =
      rules.locationType ??
      (location === 'Statewide' || location.startsWith('Statewide') ? 'Statewide' : 'County Zone');

    for (const segment of dateSegments(row.values.DATES ?? [])) {
      const segmentRules = segment.label ? matchingRules(segment.label, profile) : null;
      const yearRound = sw.yearRoundText.test(segment.text);
      const parsed = parseDateList(segment.text.replace(/\([^)]*\)/g, ' '));
      const ranges = yearRound ? [YEAR_ROUND] : parsed.ranges;
      if (ranges.length === 0) continue;

      const parenNotes = [...segment.text.matchAll(/\(([^)]*)\)/g)].map((m) => m[1]).join(', ');
      out.push(
        draft({
          page: table.page,
          locationType,
          location,
          counties: [],
          animals,
          weapon: segmentRules?.weapon ?? rules.weapon ?? defaultWeapon,
          ranges,
          tags: [...rules.tags, ...(segmentRules?.tags ?? [])],
          notes: [yearRound ? 'No closed season' : '', parenNotes, limits].filter(Boolean).join('; '),
          source: `${speciesText} | ${season} | ${segment.label ? `${segment.label}: ` : ''}${segment.text}`,
          excerpt: rowRef(key, k),
        }),
      );
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

interface DateSegment {
  readonly label: string | null;
  readonly text: string;
}

/**
 * Splits a date cell into weapon-labelled segments:
 *   ["Archery: Sept. 12 - Oct. 9", "Primitive Weapons & Youth Only", "Firearms: Oct. 10-16"]
 *   → [{Archery, Sept. 12 - Oct. 9}, {Primitive Weapons & Youth Only Firearms, Oct. 10-16}]
 * Unlabelled lines continue the current segment ("Firearms: Sept. 17-19, … Oct." + "1-3, 8-10").
 */
export function dateSegments(lines: readonly string[]): DateSegment[] {
  const segments: { label: string | null; text: string }[] = [];
  let pendingLabel = '';
  for (const raw of lines) {
    const line = raw.replace(/\*/g, '').trim();
    if (line === '') continue;
    const labelled = /^([A-Za-z][A-Za-z &/-]*):\s*(.*)$/.exec(line);
    const hasDate = parseDateList(line).ranges.length > 0 || /no closed season/i.test(line) || /^\d/.test(line);
    if (!hasDate && !labelled) {
      pendingLabel = `${pendingLabel} ${line}`.trim();
      continue;
    }
    if (labelled?.[1]) {
      segments.push({ label: `${pendingLabel} ${labelled[1]}`.trim(), text: labelled[2] ?? '' });
      pendingLabel = '';
      continue;
    }
    const current = segments.at(-1);
    if (current && (pendingLabel === '' || /^\d/.test(line))) current.text = `${current.text} ${line}`.trim();
    else segments.push({ label: pendingLabel || null, text: line });
    pendingLabel = '';
  }
  return segments;
}

function matchingRules(
  text: string,
  profile: BookletProfile,
): { weapon?: string; location?: string; locationType?: LocationType; tags: SpecificationTag[]; skip: boolean } {
  const matched: SeasonLabelRule[] = profile.statewide.seasonLabels.filter((r) => r.pattern.test(text.trim()));
  const pick = <K extends keyof SeasonLabelRule>(key: K): SeasonLabelRule[K] | undefined =>
    matched.find((r) => r[key] !== undefined)?.[key];
  return {
    weapon: pick('weapon'),
    location: pick('location'),
    locationType: pick('locationType'),
    tags: [...new Set(matched.flatMap((r) => r.tags ?? []))],
    skip: matched.some((r) => r.skip === true),
  };
}

function opportunityTags(text: string, profile: BookletProfile): SpecificationTag[] {
  return profile.statewide.opportunityTags.filter((o) => o.pattern.test(text)).flatMap((o) => o.tags);
}

/** "Fox & Bobcat" / "Bobcat, Fox, Mink, …" / "Sora and Rails" → canonical animals. */
export function splitSpecies(text: string, profile: BookletProfile): string[] {
  const aliases = profile.statewide.animalAliases;
  return text
    .split(/\s*(?:&|,|\band\b)\s*/i)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => aliases[normalizeHeader(s)] ?? singularize(toTitleCase(s, [])))
    .filter((s, idx, all) => all.indexOf(s) === idx);
}

/** Table species are often plural ("Doves", "Snow Geese", "Canada Goose Geese"): use the singular. */
function singularize(name: string): string {
  return name
    .replace(/\bGeese\b/g, 'Goose')
    .replace(/\b(\w+) \1\b/g, '$1') // "Canada Goose Goose" → "Canada Goose"
    .replace(/\b(\w{3,}[^s])s$/, '$1')
    .replace(/-(\w)/g, (_m, c: string) => `-${c.toUpperCase()}`); // "White-fronted" → "White-Fronted"
}

/** "Atkinson (south of US Hwy 82), Jefferson, and Johnson (east of GA Hwy 15)" → county names. */
export function splitCounties(text: string): string[] {
  return text
    .replace(/\([^)]*\)/g, ' ')
    .split(/\s*(?:,|;|\band\b)\s*/i)
    .map((s) => s.replace(/\bcount(y|ies)\b/gi, '').trim())
    .filter((s) => /^[A-Z][A-Za-z.'’ ]{1,30}$/.test(s));
}

function cleanTitle(title: string | null): string {
  return (title ?? '').replace(/[^A-Za-z ]/g, '').trim();
}

interface DraftInput {
  readonly page: number;
  readonly locationType: LocationType;
  readonly location: string;
  readonly counties: readonly string[];
  readonly animals: readonly string[];
  readonly weapon: string;
  readonly ranges: readonly RawDateRange[];
  readonly tags: readonly SpecificationTag[];
  readonly notes: string;
  readonly source: string;
  readonly excerpt: ExcerptRef;
}

function draft(input: DraftInput): DraftHunt {
  return {
    origin: 'parser',
    page: input.page,
    area_key: areaKey(input.location),
    location_type: input.locationType,
    location_name: input.location,
    counties: input.counties,
    animals: input.animals,
    weapon_type: input.weapon,
    date_ranges: input.ranges,
    follows_state_season: false,
    dates_not_published: false,
    weekdays: [],
    specifications: [...new Set(input.tags)],
    quota_slots: null,
    bag_limit_notes: cleanNote(input.notes),
    source_text: input.source.replace(/\s+/g, ' ').trim(),
    excerpt: input.excerpt,
  };
}

export type { TableRow };
