import type { DocumentSource } from '../domain/document.js';
import { LlmQuotaError, TruncatedOutputError } from '../domain/errors.js';
import {
  ExtractionResponseSchema,
  SUGGESTED_ANIMALS,
  SUGGESTED_WEAPONS,
  type DraftHunt,
  type ExtractedHunt,
} from '../domain/hunt.js';
import type { ContentPart, LlmProvider } from '../infra/llm/index.js';
import { mapLimit } from '../lib/concurrency.js';
import type { Logger } from '../lib/logger.js';
import type { ParseIssue } from '../parser/listings.js';
import { areaKey } from '../parser/text.js';
import { splitAnimals } from './normalize.js';

export interface GapFillDeps {
  readonly llm: LlmProvider;
  readonly logger: Logger;
}

export interface GapFillOptions {
  readonly referencePages: readonly number[];
  readonly pagesPerChunk: number;
  readonly concurrency: number;
}

export interface GapFillResult {
  readonly drafts: DraftHunt[];
  readonly llmCalls: number;
  readonly gapPages: readonly number[];
  readonly warnings: string[];
  /** Issues the LLM returned nothing for (its area got no new records). */
  readonly unresolved: readonly ParseIssue[];
}

const SYSTEM_PROMPT = `You extract hunting seasons from pages of a state hunting regulations booklet.

You receive REFERENCE pages (icon legend / how to read a listing) and TARGET pages, plus a list of
areas or lines on the target pages that an automatic parser could not read, and the parser's draft
records for those pages. Return complete, corrected records for the listed areas only.

Rules:
- One record per animal: split "Deer & Bear" or "Squirrel/Rabbit/Quail" into separate records.
- page_index is the 1-based position of the page among the TARGET pages.
- date_ranges hold month/day only (no years). Every comma-separated date or range is its own entry:
  "Sept. 12-18, Sept. 26-Oct. 16" → two ranges; "Nov. 5-7, 19-21" → Nov 5-7 and Nov 19-21.
- follows_state_season = true when the text says "State Season(s)" (or statewide season) instead of dates.
- dates_not_published = true when no dates are printed (e.g. "visit the refuge website").
- weapon_type comes from the listing's sub-header (ARCHERY, PRIMITIVE, FIREARMS, SHOTGUN ONLY …);
  otherwise use "Not Specified" ("Small Game Weapons" for small-game seasons).
- Decode icons with the legend: quota markers "Q<n>" → "Quota" plus quota_slots=n; "b" → Bonus;
  youth, specialty, mobility-impaired, sign-in, hunt & learn icons → their tags.
- Mark "Antler Restricted" only when the area header shows that icon or prints "Antler Restricted Area".
- Never emit the "State Season" tag (it is added later).
- Put bag limits and restrictions in bag_limit_notes and the printed line in source_text.
- Every listed line must yield at least one record. If its dates are relative or unclear
  ("opens after the last Saturday of waterfowl season"), set dates_not_published = true and
  explain in bag_limit_notes. If a printed date is an obvious typo ("May 16-3" for a coyote
  season that elsewhere runs May 16-31), use the evident intended range and note the correction.
- Preferred animals: ${SUGGESTED_ANIMALS.join(', ')}. Preferred weapons: ${SUGGESTED_WEAPONS.join(', ')}.`;

/**
 * Sends pages the parser flagged to the LLM in multi-page chunks and replaces
 * the parser's drafts for the areas the LLM returns. Quota exhaustion stops
 * gap filling (parser results are kept) rather than failing the request.
 */
export async function fillGaps(
  issues: readonly ParseIssue[],
  drafts: readonly DraftHunt[],
  doc: DocumentSource,
  deps: GapFillDeps,
  opts: GapFillOptions,
): Promise<GapFillResult> {
  const gapPages = [...new Set(issues.map((i) => i.page))].filter((p) => p >= 1).sort((a, b) => a - b);
  const warnings: string[] = [];
  if (gapPages.length === 0) return { drafts: [...drafts], llmCalls: 0, gapPages, warnings, unresolved: [] };

  let llmCalls = 0;
  // Mutated inside runChunk; an object keeps the type checker from narrowing it to `false`.
  const state = { quotaExhausted: false };

  const runChunk = async (pages: readonly number[], passIssues: readonly ParseIssue[]): Promise<DraftHunt[]> => {
    if (state.quotaExhausted) return [];
    llmCalls++;
    try {
      return await extractChunk(pages, passIssues, drafts, doc, deps.llm, opts.referencePages);
    } catch (err) {
      if (err instanceof TruncatedOutputError && pages.length > 1) {
        const mid = Math.ceil(pages.length / 2);
        deps.logger.warn('gap chunk truncated; splitting', { pages });
        const halves = await Promise.all([
          runChunk(pages.slice(0, mid), passIssues),
          runChunk(pages.slice(mid), passIssues),
        ]);
        return halves.flat();
      }
      if (err instanceof LlmQuotaError) state.quotaExhausted = true;
      const message = err instanceof Error ? err.message : String(err);
      warnings.push(`LLM gap filling failed for pages ${pages.join(', ')}: ${message}`);
      deps.logger.warn('gap chunk failed', { pages, error: message });
      return [];
    }
  };

  // Parser records are exact for the lines it decoded: keep them, and add only the LLM
  // records the parser has no equivalent for (the gaps).
  const known = new Set(drafts.flatMap(draftIdentities));
  const added: DraftHunt[] = [];
  let unresolved: readonly ParseIssue[] = issues;
  for (let pass = 0; pass <= MAX_RETRY_PASSES && unresolved.length > 0 && !state.quotaExhausted; pass++) {
    const passIssues = unresolved;
    const pages = [...new Set(passIssues.map((i) => i.page))].filter((p) => p >= 1).sort((a, b) => a - b);
    const results = (
      await mapLimit(chunk(pages, opts.pagesPerChunk), opts.concurrency, (c) => runChunk(c, passIssues))
    ).flat();
    // A record is new when any of its animals is new (parser drafts keep "Deer & Bear" together).
    const fresh = results.filter((d) => draftIdentities(d).some((id) => !known.has(id)));
    for (const d of fresh) for (const id of draftIdentities(d)) known.add(id);
    added.push(...fresh);
    deps.logger.info('gap filling pass', {
      pass,
      returned: results.length,
      added: fresh.map((d) => `${d.location_name}: ${draftIdentities(d).join(', ')}`),
    });
    unresolved = passIssues.filter((i) => !answered(i, fresh));
  }
  return { drafts: [...drafts, ...added], llmCalls, gapPages, warnings, unresolved };
}

/** Extra LLM passes for issues the previous pass returned nothing new for (output varies run to run). */
const MAX_RETRY_PASSES = 1;

/** An issue is answered when the LLM added a record for its area on its page. */
function answered(issue: ParseIssue, added: readonly DraftHunt[]): boolean {
  // LLM names may drop a qualifier ("… (Outside of WMAs)"): match area keys by prefix.
  const key = areaKey(issue.area ?? '');
  return added.some((d) => d.page === issue.page && (d.area_key.startsWith(key) || key.startsWith(d.area_key)));
}

/** Per animal: same area, weapon and first date (or the same "no dates" kind) → the same hunt. */
function draftIdentities(d: DraftHunt): string[] {
  const first = d.date_ranges[0];
  const when = first
    ? `${String(first.start.month)}/${String(first.start.day)}`
    : d.follows_state_season
      ? 'state'
      : 'none';
  return d.animals.map((animal) => [d.page, d.area_key, animal, d.weapon_type, when].join('|'));
}

async function extractChunk(
  pages: readonly number[],
  issues: readonly ParseIssue[],
  drafts: readonly DraftHunt[],
  doc: DocumentSource,
  llm: LlmProvider,
  referencePages: readonly number[],
): Promise<DraftHunt[]> {
  const references = referencePages.filter((p) => !pages.includes(p));
  const pageIssues = issues.filter((i) => pages.includes(i.page));
  const pageDrafts = drafts.filter((d) => pages.includes(d.page));

  const brief = [
    `TARGET pages (in order): ${pages.map((p, i) => `#${i + 1} = PDF page ${p}`).join(', ')}.`,
    'Areas / lines the parser could not read ("[icons: …]" lists the legend icons already decoded on that line; keep them as specifications):',
    ...pageIssues.map(
      (i) => `- page #${pages.indexOf(i.page) + 1}, area "${i.area ?? 'unknown'}": ${i.message} — "${i.text}"`,
    ),
    'Parser draft records for these pages (correct and complete them for the listed areas):',
    JSON.stringify(
      pageDrafts
        .filter((d) => pageIssues.some((i) => i.area !== null && d.location_name.startsWith(i.area)))
        .map((d) => ({
          page: `#${pages.indexOf(d.page) + 1}`,
          location: d.location_name,
          animals: d.animals,
          weapon: d.weapon_type,
          dates: d.date_ranges.map((r) => `${r.start.month}/${r.start.day}-${r.end.month}/${r.end.day}`),
          state_season: d.follows_state_season,
          tags: d.specifications,
        })),
    ),
  ].join('\n');

  const parts: ContentPart[] = [];
  if (references.length > 0) {
    parts.push({ type: 'text', text: 'REFERENCE pages (legend):' });
    parts.push({ type: 'pdf', data: await doc.subset(references) });
  }
  parts.push({ type: 'text', text: 'TARGET pages:' });
  parts.push({ type: 'pdf', data: await doc.subset(pages) });
  parts.push({ type: 'text', text: brief });

  const { data } = await llm.generateStructured({ system: SYSTEM_PROMPT, parts, schema: ExtractionResponseSchema });
  const knownAreas = [...new Set(pageIssues.map((i) => i.area).filter((a): a is string => a !== null))];
  return data.hunts.flatMap((h) => toDraft(h, pages, knownAreas));
}

/**
 * Maps the LLM's spelling of an area onto the parser's ("… (Outside of WMAs) (East of I-75)"
 * → "… (Outside of WMAS)" + sub-area), so records share one name and area key.
 */
function matchArea(llmName: string, knownAreas: readonly string[]): { key: string; name: string } {
  const full = areaKey(llmName);
  const subArea = /\s*(\([^)]*\))\s*$/.exec(llmName);
  const withoutSub = subArea ? llmName.slice(0, subArea.index) : llmName;
  const candidates = knownAreas
    .map((name) => ({ name, key: areaKey(name) }))
    .sort((a, b) => b.key.length - a.key.length);
  for (const area of candidates) {
    if (full === area.key) return { key: area.key, name: area.name };
    if (subArea?.[1] && areaKey(withoutSub) === area.key) return { key: area.key, name: `${area.name} ${subArea[1]}` };
    if (full.startsWith(area.key) || area.key.startsWith(full)) return { key: area.key, name: llmName };
  }
  return { key: areaKey(withoutSub), name: llmName };
}

function toDraft(hunt: ExtractedHunt, pages: readonly number[], knownAreas: readonly string[]): DraftHunt[] {
  const page = pages[hunt.page_index - 1];
  if (page === undefined) return [];
  const area = matchArea(hunt.location_name, knownAreas);
  return [
    {
      origin: 'llm',
      page,
      area_key: area.key,
      location_type: hunt.location_type,
      location_name: area.name,
      counties: hunt.counties,
      animals: splitAnimals([hunt.animal]),
      weapon_type: hunt.weapon_type,
      date_ranges: hunt.date_ranges,
      follows_state_season: hunt.follows_state_season,
      dates_not_published: hunt.dates_not_published,
      weekdays: hunt.weekdays,
      specifications: hunt.specifications.filter((t) => t !== 'State Season'),
      quota_slots: hunt.quota_slots,
      bag_limit_notes: hunt.bag_limit_notes,
      source_text: hunt.source_text,
    },
  ];
}

function chunk<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}
