/**
 * The CWD Management Area form (pure): the county list staff edit, started from the applied list.
 * The server checks it again (Georgia's counties, no county twice) and previews it before anything
 * changes.
 */
import type { SourceFormInput } from './api';

export type CwdList = Extract<SourceFormInput, { kind: 'cwd' }>;

/** True for the CWD list among the forms' inputs. */
export function isCwdList(input: SourceFormInput): input is CwdList {
  return 'kind' in input;
}
export type CwdCounty = CwdList['counties'][number];

export const CWD_PAGE = 'https://georgiawildlife.com/CWD';

/** A list to start from when none was ever applied. */
export function blankCwd(today: string): CwdList {
  return {
    kind: 'cwd',
    name: 'Chronic Wasting Disease Management Area',
    source_url: CWD_PAGE,
    as_of: today,
    counties: [],
  };
}

const key = (county: string): string =>
  county
    .trim()
    .toLowerCase()
    .replace(/\s+county$/, '');

/** Adds a county (in name order), unless it is blank or already listed. */
export function withCounty(list: CwdList, county: string, since: string | null): CwdList {
  const name = county.trim();
  if (name === '' || list.counties.some((c) => key(c.county) === key(name))) return list;
  const counties = [...list.counties, { county: name, since }].sort((a, b) => a.county.localeCompare(b.county));
  return { ...list, counties };
}

export function withoutCounty(list: CwdList, county: string): CwdList {
  return { ...list, counties: list.counties.filter((c) => c.county !== county) };
}

/** Sets a county's "since" day (empty: not known). */
export function withSince(list: CwdList, county: string, since: string): CwdList {
  return {
    ...list,
    counties: list.counties.map((c) => (c.county === county ? { ...c, since: since === '' ? null : since } : c)),
  };
}

/** Counties that can still be added, from the names we know. */
export function countyChoices(names: readonly string[], list: CwdList): string[] {
  const listed = new Set(list.counties.map((c) => key(c.county)));
  return [...new Set(names)].filter((n) => !listed.has(key(n))).sort((a, b) => a.localeCompare(b));
}

/** What would change, in words, before staff ask for the preview ("+ Brooks · − Coffee"). */
export function cwdChanges(from: CwdList | null, to: CwdList): string {
  const before = new Set((from?.counties ?? []).map((c) => key(c.county)));
  const after = new Set(to.counties.map((c) => key(c.county)));
  const added = to.counties.filter((c) => !before.has(key(c.county))).map((c) => `+ ${c.county}`);
  const removed = (from?.counties ?? []).filter((c) => !after.has(key(c.county))).map((c) => `− ${c.county}`);
  const parts = [...added, ...removed];
  return parts.length === 0 ? 'No counties added or removed' : parts.join(' · ');
}
