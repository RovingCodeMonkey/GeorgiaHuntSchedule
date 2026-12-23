/**
 * Trophy antlers in the admin area: the list's form, the wording of clashes with staff's scores, and
 * the land page's form (pure). The rules themselves are the API's (`@ga-hunts/api/antlers`).
 */
import {
  ANTLER_METHODS,
  ANTLERS_FORMAT,
  parseScore,
  scoreText,
  STAFF_ANTLER_KINDS,
  type AntlerClash,
  type AntlerMethod,
  type AntlersSeed,
  type AntlerValue,
  type ClashAnswerInput,
  type ClashChoice,
  type ClashChoices,
  type StaffAntlersInput,
} from '@ga-hunts/api/antlers';
import { z } from 'zod';
import type { LandAntlersDto, SourceFormInput } from './api';

export type { AntlerClash, AntlersSeed, ClashChoice, ClashChoices };

/** True for the trophy list among the forms' inputs. */
export function isAntlerList(input: SourceFormInput): input is AntlersSeed {
  return 'areas' in input && 'counties' in input;
}

/** How a buck was taken, with "Not known" for none. */
export const METHOD_CHOICES: { value: string; label: string }[] = [
  { value: '', label: 'Not known' },
  ...ANTLER_METHODS.map((m) => ({ value: m, label: m })),
];

export function toMethod(value: string | null): AntlerMethod | null {
  return ANTLER_METHODS.find((m) => m === value) ?? null;
}

/** 1300 → "162 4/8″"; 1296 → "162″". */
export function inchesLabel(eighths: number): string {
  return eighths % 8 === 0 ? `${String(eighths / 8)}″` : `${scoreText(eighths)}″`;
}

/** "162 4/8″ non-typical, scored, archery" or "~120″, estimate". */
export function valueLabel(value: AntlerValue & { readonly kind: string }): string {
  const estimate = value.kind === 'estimate';
  return [
    `${estimate ? '~' : ''}${inchesLabel(value.score_eighths)}${value.non_typical ? ' non-typical' : ''}`,
    estimate ? 'estimate' : 'scored',
    ...(value.method === null ? [] : [value.method.toLowerCase()]),
  ].join(', ');
}

// ----- clashes -----------------------------------------------------------------------------------

/** "1 clash", "3 clashes". */
export function clashesLabel(count: number): string {
  return `${String(count)} ${count === 1 ? 'clash' : 'clashes'}`;
}

/** The alert's title on the load and the admin Overview. */
export function clashHeading(count: number): string {
  return count === 1 ? '1 area clashes with a score staff set' : `${String(count)} areas clash with scores staff set`;
}

/** The answer that holds for a clash: one given for staff's score as it is now, or null. */
export function answerOf(clash: AntlerClash, choices: ClashChoices): ClashChoice | null {
  const answer = choices[String(clash.landId)];
  return answer?.staff_updated_at === clash.staff.updatedAt ? answer.choice : null;
}

/** The same answer to every clash given, by land id, each naming the staff score shown. */
export function answerAll(clashes: readonly AntlerClash[], choice: ClashChoice): Record<string, ClashAnswerInput> {
  return Object.fromEntries(clashes.map((c) => [String(c.landId), { choice, staff_updated_at: c.staff.updatedAt }]));
}

/** What the list said when staff set their score. */
export function baseLabel(clash: AntlerClash): string {
  return clash.staff.base
    ? `The list said ${valueLabel(clash.staff.base)} when staff changed it`
    : 'The list had no score here when staff set one';
}

// ----- the land page's form ----------------------------------------------------------------------

export interface AntlersFormValues {
  /** Blank ('') until typed. */
  inches: number | string;
  eighths: string;
  kind: StaffAntlersInput['kind'];
  method: string;
  non_typical: boolean;
  reason: string;
}

/** The form's fields, checked against the scores the server accepts (eighths). */
export function antlersFormSchema(limits: LandAntlersDto['limits']): z.ZodType<AntlersFormValues, AntlersFormValues> {
  return z
    .object({
      inches: z.union([z.number(), z.string()]),
      eighths: z.string(),
      kind: z.enum(STAFF_ANTLER_KINDS),
      method: z.string(),
      non_typical: z.boolean(),
      reason: z.string().trim().min(1, 'Say why, for the next person').max(500, 'At most 500 characters'),
    })
    .superRefine((v, ctx) => {
      const score = formEighths(v);
      if (score === null || score < limits.min || score > limits.max) {
        ctx.addIssue({
          code: 'custom',
          path: ['inches'],
          message: `Enter ${String(limits.min / 8)} to ${String(limits.max / 8)} inches`,
        });
      }
    });
}

/** The form starts from staff's score, else the one in effect, else blank. */
export function antlersValues(data: LandAntlersDto): AntlersFormValues {
  const from = data.staff ?? data.effective;
  return {
    inches: from ? Math.floor(from.score_eighths / 8) : '',
    eighths: String(from ? from.score_eighths % 8 : 0),
    kind: from?.kind === 'scored' ? 'scored' : 'estimate',
    method: from?.method ?? '',
    non_typical: from?.non_typical ?? false,
    reason: data.staff?.reason ?? '',
  };
}

/** The score typed so far, in eighths; null while there is none. */
export function formEighths(values: Pick<AntlersFormValues, 'inches' | 'eighths'>): number | null {
  if (typeof values.inches !== 'number' || !Number.isInteger(values.inches)) return null;
  return values.inches * 8 + Number(values.eighths);
}

/** What the API takes; null while the score isn't one. */
export function antlersBody(values: AntlersFormValues): StaffAntlersInput | null {
  const score = formEighths(values);
  if (score === null) return null;
  return {
    kind: values.kind,
    score_eighths: score,
    non_typical: values.non_typical,
    method: toMethod(values.method),
    reason: values.reason.trim(),
  };
}

/** 1 → "1st", 12 → "12th", 103 → "103rd". */
export function ordinal(n: number): string {
  const tens = n % 100;
  const suffix = tens >= 11 && tens <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
  return `${String(n)}${suffix}`;
}

/** "Effect: from 103rd to 59th of the 167 areas with a score." Equal scores share a place. */
export function effectLabel(
  data: Pick<LandAntlersDto, 'effective' | 'otherScores'>,
  next: number | null,
): string | null {
  if (next === null) return null;
  const place = (score: number): number => 1 + data.otherScores.filter((s) => s > score).length;
  const of = `of the ${String(data.otherScores.length + 1)} areas with a score`;
  const after = ordinal(place(next));
  if (!data.effective) return `Effect: ${after} ${of}.`;
  const before = ordinal(place(data.effective.score_eighths));
  return before === after ? `Effect: stays ${after} ${of}.` : `Effect: from ${before} to ${after} ${of}.`;
}

// ----- the list's form ---------------------------------------------------------------------------

/** One row as typed: the score stays text until the list is staged. */
export interface AntlerRow {
  /** Tells rows apart: a list may name an area twice. */
  readonly id: number;
  /** The area's name in the list, or the county. */
  readonly name: string;
  /** Our lands an area covers, when the list pins them. */
  readonly lands?: readonly string[];
  readonly score: string;
  readonly method: AntlerMethod | null;
}

export interface AntlerDraft {
  readonly source: AntlersSeed['source'];
  readonly areas: readonly AntlerRow[];
  readonly counties: readonly AntlerRow[];
}
export type AntlerTable = 'areas' | 'counties';

/** A score as the form shows it: "162 4/8", "~140" (an estimate), "215 7/8*" (non-typical). */
function scoreField(value: AntlerValue, estimate: boolean): string {
  const score = value.score_eighths % 8 === 0 ? String(value.score_eighths / 8) : scoreText(value.score_eighths);
  return `${estimate ? '~' : ''}${score}${value.non_typical ? '*' : ''}`;
}

export function antlerDraft(list: AntlersSeed | null): AntlerDraft {
  return {
    source: list?.source ?? { name: '', url: null },
    areas: (list?.areas ?? []).map((a, id) => ({
      id,
      name: a.name,
      ...(a.lands ? { lands: a.lands } : {}),
      score: scoreField(a, a.estimate),
      method: a.method,
    })),
    counties: (list?.counties ?? []).map((c, id) => ({
      id,
      name: c.county,
      score: scoreField(c, false),
      method: c.method,
    })),
  };
}

/** What is wrong with a row's score, or null. */
export function scoreProblem(row: Pick<AntlerRow, 'score'>, table: AntlerTable): string | null {
  const parsed = parseScore(row.score);
  if (!parsed) return 'Type it like 162 4/8';
  if (table === 'counties' && parsed.estimate) return 'A county record can’t be an estimate';
  return null;
}

/** The list the form would stage; null while a score can't be read or the publisher is blank. */
export function antlerList(draft: AntlerDraft): AntlersSeed | null {
  const name = draft.source.name.trim();
  const url = draft.source.url?.trim() ?? '';
  if (name === '') return null;
  const areas: AntlersSeed['areas'] = [];
  for (const row of draft.areas) {
    const score = parseScore(row.score);
    if (!score) return null;
    areas.push({
      name: row.name,
      ...(row.lands ? { lands: [...row.lands] } : {}),
      score_eighths: score.eighths,
      non_typical: score.nonTypical,
      method: row.method,
      estimate: score.estimate,
    });
  }
  const counties: AntlersSeed['counties'] = [];
  for (const row of draft.counties) {
    const score = parseScore(row.score);
    if (score?.estimate !== false) return null;
    counties.push({
      county: row.name,
      score_eighths: score.eighths,
      non_typical: score.nonTypical,
      method: row.method,
    });
  }
  return { format: ANTLERS_FORMAT, source: { name, url: url === '' ? null : url }, areas, counties };
}

const sameName = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

export function hasRow(rows: readonly AntlerRow[], name: string): boolean {
  return rows.some((r) => sameName(r.name, name));
}

/**
 * Adds a row at the top (where it can be seen). A name `start` held comes back as it was, pinned lands
 * included; another name that is one of our lands is pinned to it.
 */
export function withRow(
  draft: AntlerDraft,
  table: AntlerTable,
  name: string,
  lands: readonly string[],
  start: AntlerDraft,
): AntlerDraft {
  const typed = name.trim();
  if (typed === '' || hasRow(draft[table], typed)) return draft;
  const removed = start[table].filter((r) => sameName(r.name, typed));
  if (removed.length > 0) return { ...draft, [table]: [...removed, ...draft[table]] };
  const land = table === 'areas' ? lands.find((l) => sameName(l, typed)) : undefined;
  const id = 1 + Math.max(-1, ...[...start[table], ...draft[table]].map((r) => r.id));
  const row: AntlerRow = { id, name: land ?? typed, ...(land ? { lands: [land] } : {}), score: '', method: null };
  return { ...draft, [table]: [row, ...draft[table]] };
}

export function withoutRow(draft: AntlerDraft, table: AntlerTable, id: number): AntlerDraft {
  return { ...draft, [table]: draft[table].filter((r) => r.id !== id) };
}

export function withChange(
  draft: AntlerDraft,
  table: AntlerTable,
  id: number,
  patch: Partial<Pick<AntlerRow, 'score' | 'method'>>,
): AntlerDraft {
  return { ...draft, [table]: draft[table].map((r) => (r.id === id ? { ...r, ...patch } : r)) };
}

function countChanges(before: readonly AntlerRow[], after: readonly AntlerRow[]): number {
  const old = new Map(before.map((r) => [r.id, r]));
  const kept = new Set(after.map((r) => r.id));
  const touched = after.filter((r) => {
    const was = old.get(r.id);
    return was?.score !== r.score.trim() || was.method !== r.method;
  }).length;
  return touched + before.filter((r) => !kept.has(r.id)).length;
}

/** "2 areas and 1 county changed", or null when the form holds what it started from. */
export function draftChanges(start: AntlerDraft, now: AntlerDraft): string | null {
  const areas = countChanges(start.areas, now.areas);
  const counties = countChanges(start.counties, now.counties);
  const source =
    start.source.name !== now.source.name.trim() || (start.source.url ?? '') !== (now.source.url ?? '').trim();
  const parts = [
    areas > 0 ? `${String(areas)} ${areas === 1 ? 'area' : 'areas'}` : null,
    counties > 0 ? `${String(counties)} ${counties === 1 ? 'county' : 'counties'}` : null,
    source ? 'the publisher' : null,
  ].filter((p): p is string => p !== null);
  return parts.length === 0 ? null : `Changed: ${parts.join(', ')}`;
}
