/**
 * Trophy antler records (`antlers`): each public hunting area's best scored buck and each county's
 * record (domain/antlers.ts; first made from the owner's brief, Georgia Outdoor News's 2025 figures).
 * Nothing fetches it: staff upload a list (the committed JSON format, or the brief's columns as a CSV
 * or a pipe table) or a county file (`County, Score, Method`), or edit the list in a form. Applying stores the list, settles
 * staff's own scores against it (clashes wait for staff's answers) and works the app's estimates out
 * again.
 */
import {
  ANTLERS_FORMAT,
  AntlersSeedSchema,
  parseMethod,
  parseScore,
  scoreText,
  type AntlerArea,
  type AntlerCounty,
  type AntlersSeed,
  type ListedLandAntlers,
} from '../../domain/antlers.js';
import { countyKey } from '../../domain/county-graph.js';
import { MAX_PREVIEW_CHANGES, type CellValue } from '../../domain/data-sources.js';
import { NotFoundError, ValidationError } from '../../domain/errors.js';
import { antlerClashes, antlerResolutions, matchAntlerAreas, refreshAntlerEstimates } from '../antlers.js';
import { defineSource, diffRows, sha256, type DataSourceDeps, type UploadedFile } from './types.js';

export const antlers = defineSource<AntlersSeed>({
  key: 'antlers',
  name: 'Trophy antler records',
  description:
    'Each public hunting area’s best scored buck and each county’s record (the trophy sorts, badges and area panel).',
  publisher: 'Georgia Outdoor News',
  seasonal: false,
  inputSchema: AntlersSeedSchema,

  inputHash: (seed) =>
    sha256(
      JSON.stringify({
        source: seed.source,
        areas: [...seed.areas].sort((a, b) => a.name.localeCompare(b.name)),
        counties: [...seed.counties].sort((a, b) => countyKey(a.county).localeCompare(countyKey(b.county))),
      }),
    ),

  canFetch: () => false,

  form: { formSourceUrl: (input) => input.source.url },

  upload: {
    extensions: ['json', 'csv', 'md', 'txt'],
    async parse(file, deps) {
      const input = file.ext === 'json' ? antlersFromJson(file) : await antlersFromTable(file, deps);
      return { input, sourceUrl: input.source.url };
    },
  },

  async preview(input, _season, deps) {
    const rule = deps.profile.trophy;
    const georgia = await georgiaCounties(deps);
    const known = new Set(georgia.map(countyKey));
    const matches = await matchAntlerAreas(deps.stores, input, deps.profile);
    const { clashes, agrees } = await antlerClashes(deps.stores, matches.rows);
    const before = await deps.stores.antlers.listed();
    const lands = new Map((await deps.stores.publicLands.listDetailed()).map((l) => [l.id, l.name]));

    const errors: string[] = [];
    const outOfRange = [...input.areas, ...input.counties].filter(
      (r) => r.score_eighths < rule.validMin || r.score_eighths > rule.validMax,
    );
    for (const r of outOfRange.slice(0, 10)) {
      errors.push(
        `${'name' in r ? r.name : `${r.county} County`}: ${scoreText(r.score_eighths)}″ is outside ${String(rule.validMin / 8)}–${String(rule.validMax / 8)}″`,
      );
    }
    for (const name of matches.listedTwice) errors.push(`${name} is listed twice with different scores`);
    for (const c of input.counties) {
      if (!known.has(countyKey(c.county))) errors.push(`${c.county} isn't one of our Georgia counties`);
    }
    const countyNames = input.counties.map((c) => countyKey(c.county));
    const twice = countyNames.filter((c, i) => countyNames.indexOf(c) !== i);
    for (const c of new Set(twice)) errors.push(`${c} County is listed twice`);

    const warnings: string[] = [];
    for (const same of matches.sameLand)
      warnings.push(`Two rows name the same land; the higher score is kept: ${same}`);
    const matchedBefore = [...before.values()].filter((r) => r.kind === 'scored').length;
    const matchedNow = matches.rows.filter((r) => r.kind === 'scored').length;
    if (matchedBefore > 0 && matchedNow < matchedBefore * (1 - rule.dropWarnShare)) {
      warnings.push(
        `Only ${String(matchedNow)} lands get a scored buck, against ${String(matchedBefore)} in the list in use: a short or misread file?`,
      );
    }
    for (const landId of agrees) {
      warnings.push(`Staff’s score for ${lands.get(landId) ?? String(landId)} is removed: the list now agrees with it`);
    }

    const diff = diffRows(rows(before.values(), lands), rows(matches.rows, lands), MAX_PREVIEW_CHANGES);
    return {
      ...diff,
      facts: [
        { label: 'Areas listed', value: input.areas.length },
        { label: 'Lands with a scored buck', value: matchedNow },
        { label: 'Lands with a listed estimate', value: matches.rows.length - matchedNow },
        { label: 'County records', value: input.counties.length },
        { label: 'Clashes with staff’s scores', value: clashes.length },
      ],
      notMatched: matches.unmatched,
      looseMatches: matches.loose,
      errors,
      warnings,
      clashes,
    };
  },

  async clashes(input, deps) {
    const matches = await matchAntlerAreas(deps.stores, input, deps.profile);
    return (await antlerClashes(deps.stores, matches.rows)).clashes;
  },

  async apply(input, _season, deps, actor, choices) {
    const matches = await matchAntlerAreas(deps.stores, input, deps.profile);
    const { clashes, agrees } = await antlerClashes(deps.stores, matches.rows);
    await deps.stores.antlers.replaceList(
      matches.rows,
      input.counties,
      antlerResolutions(clashes, agrees, choices),
      actor,
    );
    deps.logger.info('computed antler estimates', await refreshAntlerEstimates(deps.stores, deps.profile));
  },

  storedSeasons: () => Promise.resolve([]),

  hasData: (_season, deps) => deps.stores.antlers.hasList(),

  async seeds(deps) {
    const seed = await deps.antlerSeeds?.read();
    return seed ? [{ season: null, input: seed, sourceUrl: seed.source.url }] : [];
  },

  seedFile(input, _season, _meta, deps) {
    if (!deps.antlerSeeds) throw new NotFoundError('Seed files are not available on this server');
    return deps.antlerSeeds.text(input);
  },
});

/** Georgia's counties (the committed outlines), else the lookup list (unit tests). */
async function georgiaCounties(deps: DataSourceDeps): Promise<readonly string[]> {
  const georgia = await deps.countyNames();
  return georgia.length > 0 ? georgia : (await deps.stores.lookups.list('county')).map((c) => c.name);
}

function rows(
  list: Iterable<ListedLandAntlers>,
  lands: ReadonlyMap<number, string>,
): Map<string, { label: string; cells: Record<string, CellValue> }> {
  return new Map(
    [...list].map((r) => [
      String(r.landId),
      {
        label: lands.get(r.landId) ?? r.sourceName,
        cells: {
          Score: `${r.kind === 'estimate' ? '~' : ''}${scoreText(r.score_eighths)}″${r.non_typical ? ' NT' : ''}`,
          Method: r.method ?? '',
          'Listed as': r.sourceName,
        },
      },
    ]),
  );
}

function antlersFromJson(file: UploadedFile): AntlersSeed {
  let json: unknown;
  try {
    json = JSON.parse(new TextDecoder().decode(file.bytes));
  } catch {
    throw new ValidationError(`${file.name} isn't valid JSON`);
  }
  const parsed = AntlersSeedSchema.safeParse(json);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new ValidationError(
      `${file.name} isn't a trophy list (the format of seed/antlers-ga.json): ${issue ? `${issue.path.join('.')} ${issue.message}` : ''}`.trim(),
    );
  }
  return parsed.data;
}

/** A byte-order mark, as spreadsheet programs write at the start of a CSV. */
const BOM = String.fromCharCode(0xfeff);

/** One line's cells: comma-separated with "quoted, cells", or a pipe table's. */
export function tableCells(line: string): string[] {
  if (line.includes('|')) {
    return line
      .replace(/^\s*\|/, '')
      .replace(/\|\s*$/, '')
      .split('|')
      .map((c) => c.trim());
  }
  const cells: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line.charAt(i);
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      cells.push(cell.trim());
      cell = '';
    } else cell += ch;
  }
  cells.push(cell.trim());
  return cells;
}

const headerKey = (h: string): string => h.toLowerCase().replace(/[^a-z]/g, '');

/** Column names each field may go by (compared without case, spaces or underscores). */
const AREA_COLUMNS = {
  area: ['area', 'publichuntingarea', 'name'],
  score: ['score'],
  type: ['scoretype', 'type'],
  method: ['weapontype', 'method', 'weapon'],
  county: ['countyrecordreference', 'countyrecord'],
  lands: ['lands', 'ourlands'],
} as const;

/**
 * The brief's columns (`Rank | Public_Hunting_Area | Score | Score_Type | Weapon_Type |
 * County_Record_Reference`) as a CSV or a pipe table, any order; `Rank` and rows whose type is an
 * estimate are ignored; an `Official` row written "~140″" loads as an estimate. A `Lands` column
 * (`;`-separated) names our lands. County records come from `County_Record_Reference` ("Houston
 * 196 2/8*"). A file with a `County, Score, Method` header replaces only the county records.
 */
export async function antlersFromTable(file: UploadedFile, deps: DataSourceDeps): Promise<AntlersSeed> {
  const decoded = new TextDecoder().decode(file.bytes);
  const lines = (decoded.startsWith(BOM) ? decoded.slice(1) : decoded)
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l !== '' && !/^\|?\s*:?-{3,}/.test(l));
  const headerAt = lines.findIndex((l) => {
    const keys = tableCells(l).map(headerKey);
    return (
      keys.includes('score') && (keys.includes('county') || keys.some((k) => AREA_COLUMNS.area.some((a) => a === k)))
    );
  });
  if (headerAt < 0) {
    throw new ValidationError(
      'The file needs a header with Area and Score columns (or County and Score for county records)',
    );
  }
  const header = tableCells(lines[headerAt] ?? '').map(headerKey);
  const at = (names: readonly string[]): number => header.findIndex((h) => names.includes(h));
  const body = lines.slice(headerAt + 1).map(tableCells);
  const source = {
    name: nonBlank(file.fields.sourceName) ?? deps.profile.trophy.publishers.list,
    url: nonBlank(file.fields.sourceUrl),
  };

  if (at(AREA_COLUMNS.area) < 0) {
    const counties = countyRows(body, {
      county: header.indexOf('county'),
      score: at(['score']),
      method: at(['method']),
    });
    const current = await deps.stores.dataLoads.current('antlers', null);
    const areas = current ? AntlersSeedSchema.parse(current.input).areas : [];
    return { format: ANTLERS_FORMAT, source, areas, counties };
  }

  const col = {
    area: at(AREA_COLUMNS.area),
    score: at(AREA_COLUMNS.score),
    type: at(AREA_COLUMNS.type),
    method: at(AREA_COLUMNS.method),
    county: at(AREA_COLUMNS.county),
    lands: at(AREA_COLUMNS.lands),
  };
  const problems: string[] = [];
  const areas: AntlerArea[] = [];
  const counties = new Map<string, AntlerCounty>();
  body.forEach((row, index) => {
    const lineNo = headerAt + index + 2;
    const cell = (i: number): string => (i < 0 ? '' : (row[i] ?? '').trim());
    const ref = /^(.+?)\s+([~<]?\d.*)$/.exec(cell(col.county));
    const refScore = ref?.[2] === undefined ? null : parseScore(ref[2]);
    if (ref?.[1] && refScore && !refScore.estimate) {
      // "Bordering Evans 223 6/8*" (Fort Stewart): the record is Evans County's.
      const county = ref[1].replace(/^bordering\s+/i, '').trim();
      const seen = counties.get(countyKey(county));
      if (!seen || refScore.eighths > seen.score_eighths) {
        counties.set(countyKey(county), {
          county,
          score_eighths: refScore.eighths,
          non_typical: refScore.nonTypical,
          method: null,
        });
      }
    }
    if (/estimate/i.test(cell(col.type))) return;
    const name = cell(col.area);
    const score = parseScore(cell(col.score));
    if (name === '') problems.push(`line ${String(lineNo)}: no area`);
    else if (!score) problems.push(`line ${String(lineNo)}: "${cell(col.score)}" isn't a score`);
    else {
      const lands = cell(col.lands)
        .split(';')
        .map((l) => l.trim())
        .filter((l) => l !== '');
      areas.push({
        name,
        ...(lands.length > 0 ? { lands } : {}),
        score_eighths: score.eighths,
        non_typical: score.nonTypical,
        method: parseMethod(cell(col.method)),
        estimate: score.estimate,
      });
    }
  });
  if (problems.length > 0) {
    throw new ValidationError(
      `The file has problems: ${problems.slice(0, 5).join('; ')}${problems.length > 5 ? '; …' : ''}`,
    );
  }
  return { format: ANTLERS_FORMAT, source, areas, counties: [...counties.values()] };
}

function countyRows(
  body: readonly string[][],
  col: { readonly county: number; readonly score: number; readonly method: number },
): AntlerCounty[] {
  const problems: string[] = [];
  const out: AntlerCounty[] = [];
  body.forEach((row, index) => {
    const county = (row[col.county] ?? '').trim();
    const text = (row[col.score] ?? '').trim();
    const score = parseScore(text);
    if (county === '' || !score || score.estimate) problems.push(`row ${String(index + 1)}: "${county} ${text}"`);
    else {
      out.push({
        county,
        score_eighths: score.eighths,
        non_typical: score.nonTypical,
        method: col.method < 0 ? null : parseMethod(row[col.method] ?? ''),
      });
    }
  });
  if (problems.length > 0) {
    throw new ValidationError(`County rows need a county and a score: ${problems.slice(0, 5).join('; ')}`);
  }
  return out;
}

/** The trimmed text, or null when there is none. */
function nonBlank(text: string | undefined): string | null {
  const trimmed = text?.trim() ?? '';
  return trimmed === '' ? null : trimmed;
}
