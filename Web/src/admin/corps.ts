/**
 * The Corps of Engineers lakes form (`corps-lands` source): each project's permit, rules, contact and
 * the hunts its published rules allow. Pure helpers; the API's schema checks what is staged.
 */
import type { CorpsHunt, CorpsLandsSeed, CorpsProject, PermitNeed } from '@ga-hunts/api/rpc';
import type { SourceFormInput } from './api';

export type { CorpsHunt, CorpsLandsSeed, CorpsProject };

export const CORPS_FORMAT = 'ga-hunts/corps-lands/v1';

/** The permit choices, as the form names them. */
export const PERMIT_CHOICES: readonly { readonly value: PermitNeed; readonly label: string }[] = [
  { value: 'yes', label: 'Needed' },
  { value: 'some', label: 'Needed in some areas' },
  { value: 'no', label: 'Not needed' },
  { value: 'unknown', label: 'The rules don’t say' },
];

export function isPermitNeed(value: string | null): value is PermitNeed {
  return PERMIT_CHOICES.some((c) => c.value === value);
}

/** True for the Corps lakes among the forms' inputs. */
export function isCorpsList(input: SourceFormInput): input is CorpsLandsSeed {
  return 'format' in input && 'projects' in input;
}

/** A new project: nothing known yet, rules as of today. */
export function blankProject(today: string): CorpsProject {
  return {
    key: '',
    land: '',
    name: '',
    phone: null,
    url: null,
    permit: { needed: 'unknown', text: null, url: null },
    rules: [],
    hunts: [],
    sources: [],
    as_of: today,
  };
}

export const blankHunt = (): CorpsHunt => ({ animal: '', weapon: null, during: null, note: null });

/** Blank text is "not given" (null), as the file keeps it. */
export function orNull(text: string): string | null {
  const trimmed = text.trim();
  return trimmed === '' ? null : trimmed;
}

/** One line per rule or link; blank lines dropped. */
export function linesOf(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l !== '');
}

/** "allatoona" from "Allatoona Lake": the key a new project gets until staff type one. */
export function keyFromName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function withProject(list: CorpsLandsSeed, index: number, patch: Partial<CorpsProject>): CorpsLandsSeed {
  return { ...list, projects: list.projects.map((p, i) => (i === index ? { ...p, ...patch } : p)) };
}

export function withoutProject(list: CorpsLandsSeed, index: number): CorpsLandsSeed {
  return { ...list, projects: list.projects.filter((_, i) => i !== index) };
}

export function withHunt(project: CorpsProject, index: number, patch: Partial<CorpsHunt>): CorpsProject {
  return { ...project, hunts: project.hunts.map((h, i) => (i === index ? { ...h, ...patch } : h)) };
}

export function withoutHunt(project: CorpsProject, index: number): CorpsProject {
  return { ...project, hunts: project.hunts.filter((_, i) => i !== index) };
}

/** What staging would send: new projects keyed from their name, blank hunts left out. */
export function corpsBody(list: CorpsLandsSeed): CorpsLandsSeed {
  return {
    format: CORPS_FORMAT,
    projects: list.projects.map((p) => ({
      ...p,
      key: p.key === '' ? keyFromName(p.name) : p.key,
      hunts: p.hunts.filter((h) => h.animal.trim() !== ''),
    })),
  };
}
