/**
 * Georgia DNR and UGA's deer rut map: each county's peak week of deer movement (domain/rut.ts). It
 * changes about once a decade, so nothing fetches it: a new map is transcribed by hand and uploaded
 * (the committed JSON format, or a CSV `county,peak_start,low_sample` with the map's name and link
 * typed beside it), and a single county is fixed in a form started from the map in use. Applying
 * makes the map the one in use; an older map stays stored and can be restored. The daily check
 * asks for the PDF's headers monthly and leaves a note when DNR replaces it.
 */
import { countyKey } from '../../domain/county-graph.js';
import { EMPTY_PROBE } from '../../domain/data-checks.js';
import { MAX_PREVIEW_CHANGES, type CellValue } from '../../domain/data-sources.js';
import { NotFoundError, ValidationError } from '../../domain/errors.js';
import { RUT_FORMAT, RutSeedSchema, type RutCounty, type RutSeed, type RutSource } from '../../domain/rut.js';
import { defineSource, diffRows, sha256, type CheckResult, type DataSourceDeps, type UploadedFile } from './types.js';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;
const ALLOWED_RUT_PDF_HOSTS = ['georgiawildlife.com', 'uga.edu', 'gadnr.org', 'gadnrle.org'] as const;

/** True when `url` is HTTPS on a Georgia DNR or UGA domain. */
export function isAllowedRutPdfUrl(url: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:' || parsed.username !== '' || parsed.password !== '') return false;
  const host = parsed.hostname.toLowerCase();
  return ALLOWED_RUT_PDF_HOSTS.some((allowed) => host === allowed || host.endsWith(`.${allowed}`));
}

/** "11-03" → "Nov 3". */
export function peakLabel(peakStart: string): string {
  const [month, day] = peakStart.split('-').map(Number);
  return `${MONTHS[(month ?? 1) - 1] ?? '?'} ${String(day ?? 0)}`;
}

export const rut = defineSource<RutSeed>({
  key: 'rut',
  name: 'Deer rut map',
  description: 'Each county’s peak week of deer movement (the rut lines, the rut filter and the Statewide rut map).',
  publisher: 'Georgia DNR and UGA',
  seasonal: false,
  inputSchema: RutSeedSchema,

  inputHash: (seed) =>
    sha256(
      JSON.stringify({
        source: seed.source,
        counties: seed.counties
          .map((c) => ({ county: countyKey(c.county), peak_start: c.peak_start, low_sample: c.low_sample }))
          .sort((a, b) => a.county.localeCompare(b.county)),
      }),
    ),

  canFetch: () => false,

  form: { formSourceUrl: (input) => input.source.url },

  upload: {
    extensions: ['json', 'csv'],
    parse(file) {
      const input = file.ext === 'csv' ? rutFromCsv(file) : rutFromJson(file);
      return Promise.resolve({ input, sourceUrl: input.source.url });
    },
  },

  check: {
    canCheck: () => true,
    // DNR replaces the map about once a decade.
    everyDays: () => 30,
    async run(ctx): Promise<CheckResult<RutSeed>> {
      const pdf = (await ctx.deps.stores.rut.active())?.source.pdf;
      if (!pdf) {
        return { probes: {}, changed: false, found: [], note: null, message: 'The map in use names no PDF to watch' };
      }
      if (!isAllowedRutPdfUrl(pdf)) {
        throw new ValidationError('Rut PDF URL must use HTTPS on a Georgia DNR or UGA domain');
      }
      const previous = ctx.previous.pdf ?? EMPTY_PROBE;
      const head = await ctx.probes.file(pdf, previous);
      if (head.notModified) {
        return { probes: { pdf: previous }, changed: false, found: [], note: null, message: 'The PDF hasn’t changed' };
      }
      const probe = {
        ...EMPTY_PROBE,
        etag: head.etag,
        lastModified: head.lastModified,
        contentSha256: head.length === null ? null : sha256(`length:${String(head.length)}`),
      };
      const seen = previous.etag ?? previous.lastModified ?? previous.contentSha256;
      if (seen === null) {
        return { probes: { pdf: probe }, changed: false, found: [], note: null, message: 'Watching DNR’s rut map PDF' };
      }
      const moved =
        differs(previous.etag, probe.etag) ||
        differs(previous.lastModified, probe.lastModified) ||
        differs(previous.contentSha256, probe.contentSha256);
      if (!moved) {
        return { probes: { pdf: probe }, changed: false, found: [], note: null, message: 'The PDF hasn’t changed' };
      }
      return {
        probes: { pdf: probe },
        changed: true,
        found: [],
        note: 'DNR replaced the rut map PDF: if its weeks changed, transcribe the new map and upload it here',
        message: `The PDF changed${probe.lastModified ? ` (${probe.lastModified})` : ''}`,
      };
    },
  },

  async preview(input, _season, deps) {
    const georgia = await georgiaCounties(deps);
    const known = new Map(georgia.map((name) => [countyKey(name), name]));
    const active = await deps.stores.rut.active();

    const errors: string[] = [];
    for (const c of input.counties) {
      if (!known.has(countyKey(c.county))) errors.push(`${c.county} isn't one of our Georgia counties`);
    }
    const listed = new Set(input.counties.map((c) => countyKey(c.county)));
    const missing = georgia.filter((name) => !listed.has(countyKey(name)));

    const warnings: string[] = [];
    if (missing.length > 0) {
      const shown = missing.slice(0, 10).join(', ');
      warnings.push(
        `${String(missing.length)} Georgia counties have no peak week, so their hunts show no rut: ${shown}${missing.length > 10 ? ', …' : ''}`,
      );
    }
    if (active) {
      const weeks = new Set(active.counties.map((c) => c.peak_start));
      const added = [...new Set(input.counties.map((c) => c.peak_start))].filter((w) => !weeks.has(w)).sort();
      if (added.length > 0) {
        warnings.push(`Peak weeks not on the map in use: ${added.map(peakLabel).join(', ')} (a typo, or a new map)`);
      }
      if (active.source.key !== input.source.key) {
        warnings.push(
          `A new map: it replaces “${active.source.name}” as the map in use (the old one is kept and can be restored)`,
        );
      }
    }

    const diff = diffRows(rows(active?.counties ?? []), rows(input.counties), MAX_PREVIEW_CHANGES);
    return {
      ...diff,
      facts: [
        { label: 'Counties', value: input.counties.length },
        { label: 'Peak weeks', value: new Set(input.counties.map((c) => c.peak_start)).size },
        { label: 'Less certain counties', value: input.counties.filter((c) => c.low_sample).length },
      ],
      notMatched: [],
      looseMatches: [],
      errors,
      warnings,
    };
  },

  async apply(input, _season, deps) {
    await deps.stores.rut.replace(input);
  },

  storedSeasons: () => Promise.resolve([]),

  async hasData(_season, deps) {
    return (await deps.stores.rut.active()) !== null;
  },

  async seeds(deps) {
    const seed = await deps.rutSeeds?.read();
    return seed ? [{ season: null, input: seed, sourceUrl: seed.source.url }] : [];
  },

  seedFile(input, _season, _meta, deps: DataSourceDeps) {
    if (!deps.rutSeeds) throw new NotFoundError('Seed files are not available on this server');
    return deps.rutSeeds.text(input);
  },
});

const differs = (a: string | null, b: string | null): boolean => a !== null && b !== null && a !== b;

/** Georgia's counties (the committed outlines), else the lookup list (unit tests). */
async function georgiaCounties(deps: DataSourceDeps): Promise<readonly string[]> {
  const georgia = await deps.countyNames();
  return georgia.length > 0 ? georgia : (await deps.stores.lookups.list('county')).map((c) => c.name);
}

function rows(counties: readonly RutCounty[]): Map<string, { label: string; cells: Record<string, CellValue> }> {
  return new Map(
    counties.map((c) => [
      countyKey(c.county),
      {
        label: `${c.county} County`,
        cells: { 'Peak week': peakLabel(c.peak_start), 'Less certain': c.low_sample ? 'Yes' : 'No' },
      },
    ]),
  );
}

function rutFromJson(file: UploadedFile): RutSeed {
  let json: unknown;
  try {
    json = JSON.parse(new TextDecoder().decode(file.bytes));
  } catch {
    throw new ValidationError(`${file.name} isn't valid JSON`);
  }
  const parsed = RutSeedSchema.safeParse(json);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new ValidationError(
      `${file.name} isn't a rut map (the format of seed/rut-ga.json): ${issue ? `${issue.path.join('.')} ${issue.message}` : ''}`.trim(),
    );
  }
  return parsed.data;
}

/** A byte-order mark, as spreadsheet programs write at the start of a CSV. */
const BOM = String.fromCharCode(0xfeff);
const YES: ReadonlySet<string> = new Set(['true', 'yes', 'y', '1', '*']);
const NO: ReadonlySet<string> = new Set(['false', 'no', 'n', '0', '']);

/**
 * A CSV with a `county,peak_start,low_sample` header (any order, any case): peak weeks as MM-DD or
 * M/D, low sample as yes/no, true/false, 1/0 or "*". The map's name, link and key come from the
 * upload's fields.
 */
export function rutFromCsv(file: UploadedFile): RutSeed {
  const { sourceKey, sourceName, sourceUrl } = file.fields;
  if (!sourceKey || !sourceName || !sourceUrl) {
    throw new ValidationError('A CSV needs the map’s key, name and DNR link beside it');
  }
  const decoded = new TextDecoder().decode(file.bytes);
  const lines = (decoded.startsWith(BOM) ? decoded.slice(1) : decoded)
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '');
  const cells = (line: string): string[] =>
    line.split(',').map((c) =>
      c
        .trim()
        .replace(/^"(.*)"$/, '$1')
        .trim(),
    );
  const header = cells(lines[0] ?? '').map((h) => h.toLowerCase());
  const at = {
    county: header.indexOf('county'),
    peak: header.indexOf('peak_start'),
    low: header.indexOf('low_sample'),
  };
  if (at.county < 0 || at.peak < 0) throw new ValidationError('The CSV needs a county,peak_start,low_sample header');

  const problems: string[] = [];
  const counties: RutCounty[] = [];
  lines.slice(1).forEach((line, index) => {
    const row = cells(line);
    const lineNo = index + 2;
    const county = row[at.county] ?? '';
    const peak = peakStartOf(row[at.peak] ?? '');
    const low = at.low < 0 ? '' : (row[at.low] ?? '').toLowerCase();
    if (county === '') problems.push(`line ${String(lineNo)}: no county`);
    else if (peak === null) problems.push(`line ${String(lineNo)}: "${row[at.peak] ?? ''}" isn't a date (MM-DD)`);
    else if (!YES.has(low) && !NO.has(low))
      problems.push(`line ${String(lineNo)}: low_sample "${low}" isn't yes or no`);
    else counties.push({ county, peak_start: peak, low_sample: YES.has(low) });
  });
  if (problems.length > 0) {
    throw new ValidationError(
      `The CSV has problems: ${problems.slice(0, 5).join('; ')}${problems.length > 5 ? '; …' : ''}`,
    );
  }
  const source: RutSource = { key: sourceKey, name: sourceName, url: sourceUrl };
  const parsed = RutSeedSchema.safeParse({ format: RUT_FORMAT, source, counties });
  if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message ?? 'The CSV isn’t a rut map');
  return parsed.data;
}

/** "11-03", "11/3" or "11/03" → "11-03"; null otherwise. */
function peakStartOf(text: string): string | null {
  const match = /^(\d{1,2})[-/](\d{1,2})$/.exec(text.trim());
  if (!match) return null;
  const [month, day] = [Number(match[1]), Number(match[2])];
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return `${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}
