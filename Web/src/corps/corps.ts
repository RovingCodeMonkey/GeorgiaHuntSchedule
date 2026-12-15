/**
 * Corps of Engineers lakes (`HuntDto.corps`, `PublicLandDto.corps`): the project's permit and rules,
 * and the hunts the site makes from them (`rule_made`). Pure wording.
 */
import type { CorpsProjectDto, LandCorpsDto, PermitNeed } from '@ga-hunts/api/rpc';

/** The card's line, by whether the project's permit is needed. */
export const PERMIT_LINES: Readonly<Record<PermitNeed, string>> = {
  yes: 'Corps permit needed',
  some: 'Corps permit needed in some areas',
  no: 'Corps lake rules apply',
  unknown: 'Corps lake rules apply',
};

/** The area page's permit sentence. */
const PERMIT_SENTENCES: Readonly<Record<PermitNeed, string>> = {
  yes: 'You need the project’s hunting permit.',
  some: 'Some areas need the project’s hunting permit.',
  no: 'No project permit is needed; Georgia’s licences and the project’s rules apply.',
  unknown: 'The project’s rules don’t say whether a permit is needed: call the project office.',
};

/** Said wherever a hunt was made from a project's rules. */
export const CORPS_RULE_NOTE =
  'Listed from the Corps project’s rules and Georgia’s seasons; it isn’t in DNR’s booklet. Check the project’s rules and hunting map before you go.';

/** The card's line: "Corps permit needed"; null away from a Corps lake. */
export function corpsLine(corps: Pick<CorpsProjectDto, 'permit'> | null): string | null {
  return corps ? PERMIT_LINES[corps.permit.needed] : null;
}

/** "You need the project's hunting permit. $25 a season…". */
export function permitSentence(corps: Pick<CorpsProjectDto, 'permit'>): string {
  const base = PERMIT_SENTENCES[corps.permit.needed];
  return corps.permit.text ? `${base} ${corps.permit.text}` : base;
}

/**
 * A project hunt as the area page lists it: "Deer: archery only", "Feral Hog: archery only, during
 * deer season", "Squirrel: Georgia's weapons".
 */
export function corpsHuntLabel(h: Omit<LandCorpsDto['hunts'][number], 'note'>): string {
  const how = [h.weapon ? `${h.weapon.toLowerCase()} only` : 'Georgia’s weapons'];
  if (h.during) how.push(`during ${h.during.toLowerCase()} season`);
  return `${h.animal}: ${how.join(', ')}`;
}

/** "Rules as of Dec 15, 2026". */
export function asOfLabel(iso: string): string {
  const date = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return `Rules as of ${iso}`;
  return `Rules as of ${date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })}`;
}
