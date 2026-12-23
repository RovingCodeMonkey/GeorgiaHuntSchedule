/**
 * Trophy antlers: the best buck on record for each public land and county (trophy plan,
 * `docs/history/2026-12-trophy-sort/`). Pure: score parsing and labels, which score a land gets, the
 * calculated estimate, the antler factor the trophy sorts use, and the rule that decides whether a
 * new list clashes with a score staff set by hand.
 *
 * Scores are whole eighths of an inch (`162 4/8` is 1300), so comparisons are exact.
 */
import { z } from 'zod';

/** How a buck was taken, as both sources are read into it. */
export const ANTLER_METHODS = ['Firearms', 'Archery', 'Crossbow', 'Muzzleloader', 'Found', 'Other'] as const;
export type AntlerMethod = (typeof ANTLER_METHODS)[number];

/**
 * Where a land's score comes from: a scored buck taken there, its parent area's (a tract with none
 * of its own), or an estimate (listed as one, or calculated).
 */
export const ANTLER_KINDS = ['scored', 'parent', 'estimate'] as const;
export type AntlerKind = (typeof ANTLER_KINDS)[number];

/** What staff say their score is. */
export const STAFF_ANTLER_KINDS = ['scored', 'estimate'] as const;
export type StaffAntlerKind = (typeof STAFF_ANTLER_KINDS)[number];

export const ANTLERS_FORMAT = 'ga-hunts/antlers@1';
export const DEER_REGISTRY_FORMAT = 'ga-hunts/deer-registry@1';

const eighths = z.number().int().nonnegative();

/** One row of the trophy list: an area's best buck. */
export const AntlerAreaSchema = z.object({
  /** The list's name for the area. */
  name: z.string().trim().min(1),
  /** Our lands it covers, by name; absent: the name is matched like other sources' names. */
  lands: z.array(z.string().trim().min(1)).min(1).optional(),
  score_eighths: eighths,
  non_typical: z.boolean(),
  method: z.enum(ANTLER_METHODS).nullable(),
  /** Listed as an estimate ("~140″"): it ranks as one. */
  estimate: z.boolean(),
});
export type AntlerArea = z.infer<typeof AntlerAreaSchema>;

/** One county's record in the trophy list (county-wide: it includes private land). */
export const AntlerCountySchema = z.object({
  county: z.string().trim().min(1),
  score_eighths: eighths,
  non_typical: z.boolean(),
  method: z.enum(ANTLER_METHODS).nullable(),
});
export type AntlerCounty = z.infer<typeof AntlerCountySchema>;

export const AntlerSourceSchema = z.object({
  name: z.string().trim().min(1),
  url: z.string().trim().min(1).nullable(),
});

/** The `antlers` source's input and seed file (`seed/antlers-ga.json`). */
export const AntlersSeedSchema = z.object({
  format: z.literal(ANTLERS_FORMAT),
  source: AntlerSourceSchema,
  areas: z.array(AntlerAreaSchema),
  counties: z.array(AntlerCountySchema),
});
export type AntlersSeed = z.infer<typeof AntlersSeedSchema>;

/** One officially scored buck in the Georgia Deer Registry. Hunters' names are never kept. */
export const RegistryBuckSchema = z.object({
  /** The county as the registry spells it, after the profile's alias list. */
  county: z.string().trim(),
  score_eighths: eighths,
  /** Null: the registry gives no record type. */
  non_typical: z.boolean().nullable(),
  method: z.enum(ANTLER_METHODS).nullable(),
  year: z.number().int().nullable(),
});
export type RegistryBuck = z.infer<typeof RegistryBuckSchema>;

/** The `deer-registry` source's input and seed file (`seed/deer-registry.json`), without names. */
export const DeerRegistrySeedSchema = z.object({
  format: z.literal(DEER_REGISTRY_FORMAT),
  source: AntlerSourceSchema,
  rows: z.array(RegistryBuckSchema),
});
export type DeerRegistrySeed = z.infer<typeof DeerRegistrySeedSchema>;

/** The profile's numbers and words for trophy antlers (`BookletProfile.trophy`, DESIGN.md rule 11). */
export interface TrophyRule {
  /** Animals whose hunts carry antler scores and the trophy sorts ("Deer"). */
  readonly animals: readonly string[];
  /** The middle scored area, in eighths: the antler factor is 1 there. */
  readonly typicalEighths: number;
  /** Every this many inches above or below the middle doubles or halves the factor. */
  readonly stepInches: number;
  readonly factorMin: number;
  readonly factorMax: number;
  /** The factor of a hunt whose land has no score. */
  readonly missingFactor: number;
  /** Scores outside this range (eighths) stop a load: a typo. */
  readonly validMin: number;
  readonly validMax: number;
  /** A load matching fewer areas than this share of the list in use is a warning. */
  readonly dropWarnShare: number;
  readonly estimate: EstimateRule;
  readonly registry: RegistryRule;
  /** Credited on the area page and in the Data sources list. */
  readonly publishers: { readonly list: string; readonly registry: string };
}

/** The calculated estimate (plan section 2, tested by `npm run antler-test`). */
export interface EstimateRule {
  /** Inches before the two terms. */
  readonly base: number;
  /** × ln(1 + registry bucks per 100 sq mi of the county). */
  readonly densityWeight: number;
  /** × ln(1 + bucks checked in on the area per season). */
  readonly checkinWeight: number;
  /** Bucks a season for an area without check-in data (the middle scored area). */
  readonly defaultCheckins: number;
  /** Whole inches. */
  readonly min: number;
  readonly max: number;
}

/** Where the Georgia Deer Registry is read, and how its rows are cleaned. */
export interface RegistryRule {
  /** The public page that frames the list (credited, and the load's link). */
  readonly pageUrl: string;
  /** The list itself: an HTML table answered to a form POST. */
  readonly listUrl: string;
  readonly listForm: Readonly<Record<string, string>>;
  /** A fetch holding fewer rows than this share of those stored stops the load. */
  readonly minShare: number;
  /** Lower-case misspellings → the county's name ("chattahooch" → "Chattahoochee"). */
  readonly countyAliases: Readonly<Record<string, string>>;
}

// ---------------------------------------------------------------------------
// Scores as text
// ---------------------------------------------------------------------------

export interface ParsedScore {
  readonly eighths: number;
  /** "~158″": an estimate. */
  readonly estimate: boolean;
  /** "215 7/8*": a non-typical rack. */
  readonly nonTypical: boolean;
  /** "<100″": below the figure given (read as that figure, an estimate). */
  readonly below: boolean;
}

/**
 * Reads a score as the lists write it: `215 7/8*`, `160 5/8`, `150-5/8`, `150-1/4`, `126/1/8`,
 * `~158"`, `<100"`, `140 0/8`, `162`. Null for anything else.
 */
export function parseScore(text: string): ParsedScore | null {
  let rest = text.trim();
  let estimate = false;
  let below = false;
  if (rest.startsWith('~')) {
    estimate = true;
    rest = rest.slice(1).trim();
  } else if (rest.startsWith('<')) {
    estimate = true;
    below = true;
    rest = rest.slice(1).trim();
  }
  let nonTypical = false;
  for (;;) {
    const last = rest.at(-1);
    if (last === '*') nonTypical = true;
    else if (last !== '"' && last !== '″' && last !== "'") break;
    rest = rest.slice(0, -1).trim();
  }
  const match = /^(\d{2,3})(?:\s*[- /]\s*(\d)\s*\/\s*(\d))?$/.exec(rest);
  if (!match) return null;
  const whole = Number(match[1]);
  let part = 0;
  if (match[2] !== undefined && match[3] !== undefined) {
    const [num, den] = [Number(match[2]), Number(match[3])];
    if (den === 0 || 8 % den !== 0 || num >= den) return null;
    part = num * (8 / den);
  }
  return { eighths: whole * 8 + part, estimate, nonTypical, below };
}

/** 1300 → "162 4/8". */
export function scoreText(scoreEighths: number): string {
  return `${String(Math.floor(scoreEighths / 8))} ${String(scoreEighths % 8)}/8`;
}

/** Whole inches, rounded down so a badge never overstates. */
export function scoreInches(scoreEighths: number): number {
  return Math.floor(scoreEighths / 8);
}

const METHOD_WORDS: readonly [RegExp, AntlerMethod][] = [
  [/^(firearms?|gun|rifle|shotgun)\b|\(default\)/i, 'Firearms'],
  [/^cross\s*bow|\(c\)/i, 'Crossbow'],
  [/^(archery|bow)\b|\(b\)/i, 'Archery'],
  [/^(muzzle\s*loader|black\s*powde?r?|primitive)|\(m\)/i, 'Muzzleloader'],
  [/^(found|pick-?\s*up)|\(p\)/i, 'Found'],
];

/**
 * A method as either source writes it ("Firearm (Default)", "Bow (b)", "Blackpowde", "Found");
 * "Other" for one it doesn't know, null when blank or unscored ("N/A (Unscored)").
 */
export function parseMethod(text: string): AntlerMethod | null {
  const value = text.trim();
  if (value === '' || /^n\/?a\b|unscored/i.test(value)) return null;
  for (const [pattern, method] of METHOD_WORDS) if (pattern.test(value)) return method;
  return 'Other';
}

/** "Rich Mountain WMA— Cartecay Tract" → "Rich Mountain WMA"; null for a land that isn't a tract. */
export function parentLandName(name: string): string | null {
  const at = name.search(/\s*[—–]\s*/);
  if (at <= 0) return null;
  return name.slice(0, at).trim();
}

// ---------------------------------------------------------------------------
// Which score a land gets
// ---------------------------------------------------------------------------

/** A score as one source gives it. */
export interface AntlerValue {
  readonly score_eighths: number;
  readonly non_typical: boolean;
  readonly method: AntlerMethod | null;
}

/** Staff's score for a land: the list's score when they set it (`base`) decides clashes. */
export interface StaffAntlers extends AntlerValue {
  readonly kind: StaffAntlerKind;
  readonly reason: string;
  readonly base: ListedAntlers | null;
}

/** A land's row in the list (an estimate when listed as one). */
export interface ListedAntlers extends AntlerValue {
  readonly kind: StaffAntlerKind;
}

/** The score a land shows and ranks by. */
export interface LandAntlers extends AntlerValue {
  readonly kind: AntlerKind;
  /** Who said so: staff, the list, the parent area's score, or the app's estimate. */
  readonly source: 'staff' | 'list' | 'parent' | 'calculated';
}

/**
 * The first that exists: staff's score, a scored buck in the list, the parent area's scored buck, an
 * estimate in the list, the calculated estimate. Null: none (a land with no county set).
 */
export function bestAntlers(given: {
  readonly staff: StaffAntlers | null;
  readonly listed: ListedAntlers | null;
  /** The parent area's own score (its staff score or scored buck), for a tract. */
  readonly parent: LandAntlers | null;
  readonly calculatedEighths: number | null;
}): LandAntlers | null {
  const { staff, listed, parent, calculatedEighths } = given;
  if (staff) return { ...valueOf(staff), kind: staff.kind, source: 'staff' };
  if (listed?.kind === 'scored') return { ...valueOf(listed), kind: 'scored', source: 'list' };
  if (parent?.kind === 'scored') return { ...valueOf(parent), kind: 'parent', source: 'parent' };
  if (listed) return { ...valueOf(listed), kind: 'estimate', source: 'list' };
  if (calculatedEighths !== null) {
    return {
      score_eighths: calculatedEighths,
      non_typical: false,
      method: null,
      kind: 'estimate',
      source: 'calculated',
    };
  }
  return null;
}

function valueOf(v: AntlerValue): AntlerValue {
  return { score_eighths: v.score_eighths, non_typical: v.non_typical, method: v.method };
}

/** Whether a score ranks as a guess (half weight in the sorts). */
export function isEstimate(kind: AntlerKind): boolean {
  return kind !== 'scored';
}

// ---------------------------------------------------------------------------
// The calculated estimate
// ---------------------------------------------------------------------------

/**
 * `base + densityWeight × ln(1 + registry bucks per 100 sq mi) + checkinWeight × ln(1 + bucks
 * checked in per season)`, rounded to whole inches and kept within min–max. For several counties
 * their logs are averaged. Null when the land has no county. Returns eighths.
 */
export function estimateEighths(
  registryPer100SqMi: readonly number[],
  checkinsPerSeason: number | null,
  rule: EstimateRule,
): number | null {
  if (registryPer100SqMi.length === 0) return null;
  const density =
    registryPer100SqMi.reduce((sum, d) => sum + Math.log1p(Math.max(0, d)), 0) / registryPer100SqMi.length;
  const checkins = Math.log1p(Math.max(0, checkinsPerSeason ?? rule.defaultCheckins));
  const inches = rule.base + rule.densityWeight * density + rule.checkinWeight * checkins;
  return Math.min(rule.max, Math.max(rule.min, Math.round(inches))) * 8;
}

// ---------------------------------------------------------------------------
// The antler factor (the trophy sorts)
// ---------------------------------------------------------------------------

/**
 * `2 ^ ((score − typical) / step)`, kept within factorMin–factorMax; estimates count half as far
 * from the middle. A land with no score counts `missingFactor`; an Antlerless Only hunt 0.
 */
export function antlerFactor(
  antlers: { readonly score_eighths: number; readonly kind: AntlerKind } | null,
  antlerlessOnly: boolean,
  rule: TrophyRule,
): number {
  if (antlerlessOnly) return 0;
  if (!antlers) return rule.missingFactor;
  const inchesFromMiddle = (antlers.score_eighths - rule.typicalEighths) / 8;
  const exponent = (inchesFromMiddle / rule.stepInches) * (isEstimate(antlers.kind) ? 0.5 : 1);
  return Math.min(rule.factorMax, Math.max(rule.factorMin, 2 ** exponent));
}

// ---------------------------------------------------------------------------
// Clashes between a new list and staff's scores
// ---------------------------------------------------------------------------

/**
 * What a new list does to staff's score for a land (plan section 6):
 * - `keep`: the list says what it said when staff set theirs (or only guesses): nobody is asked.
 * - `drop`: the list now says what staff said: staff's score is removed.
 * - `clash`: the list says something else, or no longer lists a scored buck there: staff choose.
 */
export type ClashOutcome = 'keep' | 'drop' | 'clash';

export function clashOutcome(staff: StaffAntlers, listed: ListedAntlers | null): ClashOutcome {
  // Estimates never clash: staff's score already replaced a guess.
  if (listed?.kind === 'estimate') return 'keep';
  const base = staff.base?.kind === 'scored' ? staff.base : null;
  if (!listed) return base ? 'clash' : 'keep';
  if (base && sameScore(listed, base)) return 'keep';
  if (sameScore(listed, staff)) return 'drop';
  return 'clash';
}

export function sameScore(a: AntlerValue, b: AntlerValue): boolean {
  return a.score_eighths === b.score_eighths && a.non_typical === b.non_typical;
}

// ---------------------------------------------------------------------------
// What the store holds
// ---------------------------------------------------------------------------

/** Staff's score as stored, with when and by whom. */
export interface StoredStaffAntlers extends StaffAntlers {
  readonly updatedAt: string;
  readonly updatedBy: string | null;
}

/** What staff send: the score, its kind, and why (the base is filled in from the list). */
export const StaffAntlersInputSchema = z.object({
  kind: z.enum(STAFF_ANTLER_KINDS),
  score_eighths: eighths,
  non_typical: z.boolean(),
  method: z.enum(ANTLER_METHODS).nullable(),
  reason: z.string().trim().min(1).max(500),
});
export type StaffAntlersInput = z.infer<typeof StaffAntlersInputSchema>;

/** The list's row for a land, as applied. */
export interface ListedLandAntlers extends ListedAntlers {
  readonly landId: number;
  /** The list's name for the area. */
  readonly sourceName: string;
}

/** The app's own score for a land (`refreshAntlerEstimates`). */
export interface CalculatedLandAntlers extends AntlerValue {
  readonly landId: number;
  readonly kind: 'parent' | 'estimate';
  /** The parent land's name, for `parent`. */
  readonly sourceName: string | null;
}

/** A county's record, as the list or the registry gives it (county-wide). */
export interface CountyAntlerRecord extends AntlerValue {
  readonly county: string;
}

/** A county's record as hunters see it: the higher of the list's and the registry's. */
export interface ShownCountyRecord extends CountyAntlerRecord {
  readonly source: 'list' | 'registry';
}

/** What a hunt card shows: its land's score, and the highest record among the land's counties. */
export interface HuntAntlers extends LandAntlers {
  readonly county: ShownCountyRecord | null;
}

/** The area page's "Trophy bucks". */
export interface LandTrophy {
  readonly antlers: LandAntlers | null;
  /** Among the lands with a scored buck; null for an estimate or no score. */
  readonly place: number | null;
  readonly scored_areas: number;
  readonly county_records: readonly ShownCountyRecord[];
  readonly publishers: TrophyRule['publishers'];
}

/** One land's antler rows side by side (the admin land page). */
export interface LandAntlerDetail {
  readonly version: number;
  readonly listed: ListedLandAntlers | null;
  readonly calculated: CalculatedLandAntlers | null;
  readonly staff: StoredStaffAntlers | null;
}

/**
 * What applying a list does to one staff score: remove it (the list agrees, or staff chose the
 * list's), or keep it remembering the new list's row (staff chose theirs).
 */
export type StaffAntlerResolution =
  | { readonly landId: number; readonly action: 'remove'; readonly why: 'agrees' | 'chosen' }
  | { readonly landId: number; readonly action: 'rebase'; readonly base: ListedAntlers | null };

/** One clash a load asks staff about. */
export interface AntlerClash {
  readonly landId: number;
  readonly landName: string;
  readonly staff: StaffAntlers & { readonly updatedAt: string; readonly updatedBy: string | null };
  /** The new list's row; null: it no longer lists the area. */
  readonly listed: ListedAntlers | null;
}

/** Staff's answer to one clash, remembered with the staff score it answered. */
export const CLASH_CHOICES = ['staff', 'list'] as const;
export type ClashChoice = (typeof CLASH_CHOICES)[number];

export const ClashAnswerSchema = z.object({
  choice: z.enum(CLASH_CHOICES),
  /** Staff's score when the answer was given: a later change asks again. */
  staff_updated_at: z.string(),
  answered_by: z.string().nullable(),
});
export type ClashAnswer = z.infer<typeof ClashAnswerSchema>;

/** An answer as staff send it: `staff_updated_at` is the staff score they were looking at. */
export const ClashAnswerInputSchema = ClashAnswerSchema.omit({ answered_by: true });
export type ClashAnswerInput = z.infer<typeof ClashAnswerInputSchema>;

/** A load's answers, keyed by land id. */
export const ClashChoicesSchema = z.record(z.string(), ClashAnswerSchema);
export type ClashChoices = z.infer<typeof ClashChoicesSchema>;

/** The clashes still waiting for an answer that holds (none, or one given for an older staff score). */
export function openClashes(clashes: readonly AntlerClash[], choices: ClashChoices): AntlerClash[] {
  return clashes.filter((c) => choices[String(c.landId)]?.staff_updated_at !== c.staff.updatedAt);
}
