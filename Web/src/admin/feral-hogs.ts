/**
 * Staff's feral hog marks (the land edit page's Feral hogs section and the lands list's Hogs
 * column). Pure: the API resolves each section's status and counts the hog hunts.
 */
import type { FeralHogSectionDto, FeralHogsBody, FeralHogsDto, LandHogListStatus } from './api';

/** The section's control: follow the booklet's evidence, or staff's own mark. */
export type HogChoice = 'evidence' | 'yes' | 'no';

export const HOG_CHOICES: readonly { readonly value: HogChoice; readonly label: string }[] = [
  { value: 'evidence', label: 'Use the evidence' },
  { value: 'yes', label: 'Has hogs' },
  { value: 'no', label: 'No hogs' },
];

/** The lands list's Hogs column and filter. */
export const LAND_HOG_STATUSES = ['yes', 'evidence', 'no', 'unknown'] as const satisfies readonly LandHogListStatus[];

export const LAND_HOG_LABELS: Readonly<Record<LandHogListStatus, string>> = {
  yes: 'Has hogs',
  evidence: 'From the booklet',
  no: 'No hogs',
  unknown: 'Unknown',
};

export const LAND_HOG_COLORS: Readonly<Record<LandHogListStatus, string>> = {
  yes: 'teal',
  evidence: 'blue',
  no: 'gray',
  unknown: 'gray',
};

export function choiceOf(section: Pick<FeralHogSectionDto, 'mark'>): HogChoice {
  return section.mark?.status ?? 'evidence';
}

/** What a section resolves to, in words: "Has hogs (staff)", "Has hogs (booklet)", "Unknown". */
export function hogStatusLabel(section: Pick<FeralHogSectionDto, 'status' | 'source'>): string {
  if (section.status === 'unknown') return 'Unknown: no hog hunts';
  const what = section.status === 'yes' ? 'Has hogs' : 'No hogs';
  return section.source === 'staff' ? `${what} (staff)` : `${what} (from the booklet)`;
}

/** "2026 booklet p. 112, Alligator Creek WMA: Feral hogs may be hunted with dogs." */
export function evidenceLine(e: FeralHogsDto['evidence'][number]): string {
  const what = e.kind === 'hunt' ? `prints a feral hog hunt: ${e.text}` : e.text;
  return `${String(e.season_start_year)} booklet p. ${String(e.page)}, ${e.location_name}: ${what}`;
}

/** The section's name on the page: the whole land, or its booklet name. */
export function sectionLabel(section: Pick<FeralHogSectionDto, 'location_name'>): string {
  return section.location_name === '' ? 'Whole land' : section.location_name;
}

/**
 * Whether a section would have hogs after the change: its own choice, else the whole land's, else
 * the evidence (as the API resolves it, by the land's evidence being any section's).
 */
function hasHogsAfter(
  section: FeralHogSectionDto,
  choices: ReadonlyMap<string, HogChoice>,
  land: FeralHogSectionDto,
  evidence: boolean,
): boolean {
  const own = choices.get(section.location_name) ?? choiceOf(section);
  if (own !== 'evidence') return own === 'yes';
  const whole = choices.get('') ?? choiceOf(land);
  if (whole !== 'evidence') return whole === 'yes';
  return evidence;
}

/** The marks that changed, as the PUT body's list (null clears staff's mark). */
export function hogMarksBody(
  data: FeralHogsDto,
  choices: ReadonlyMap<string, HogChoice>,
  notes: ReadonlyMap<string, string> = new Map(),
): FeralHogsBody['marks'] {
  return data.sections.flatMap((s) => {
    const choice = choices.get(s.location_name) ?? choiceOf(s);
    const note = (notes.get(s.location_name) ?? s.mark?.note ?? '').trim();
    if (choice === choiceOf(s) && note === (s.mark?.note ?? '')) return [];
    return [
      {
        location_name: s.location_name,
        status: choice === 'evidence' ? null : choice,
        note: choice === 'evidence' || note === '' ? null : note,
      },
    ];
  });
}

export interface HogChangeSummary {
  /** "Adds about 23 hog hunts (latest season)" / "Removes 8 hog hunts; 2 people have marked them". */
  readonly text: string | null;
  /** Hog hunts with people's marks go: ask before saving. */
  readonly confirm: boolean;
}

/**
 * What saving does to the land's hog hunts. Removals count every season's rows and the people's
 * marks on them; additions are the rows the latest season would make.
 */
export function hogChangeSummary(data: FeralHogsDto, choices: ReadonlyMap<string, HogChoice>): HogChangeSummary {
  const [land, ...sections] = data.sections;
  if (!land) return { text: null, confirm: false };
  const evidence = data.evidence.length > 0;
  const before = (s: FeralHogSectionDto): boolean => s.status === 'yes';
  // A single-name land shows only the whole land; its rows still sit under its one name.
  const rows = sections.length > 0 ? sections : [land];
  let adds = 0;
  let removes = 0;
  let marks = 0;
  for (const s of rows) {
    const after = hasHogsAfter(s, choices, land, evidence);
    if (after && !before(s)) adds += s.hog_hunts_if_yes;
    if (!after && before(s)) {
      removes += s.hog_hunts;
      marks += s.user_marks;
    }
  }
  const parts: string[] = [];
  if (adds > 0) parts.push(`Adds ${huntsLabel(adds)} in the latest season`);
  if (removes > 0) {
    parts.push(
      `Removes ${huntsLabel(removes)}` +
        (marks > 0 ? `; ${String(marks)} ${marks === 1 ? 'mark on them goes' : 'marks on them go'} too` : ''),
    );
  }
  return { text: parts.length > 0 ? parts.join('. ') : null, confirm: marks > 0 };
}

function huntsLabel(n: number): string {
  return `${String(n)} hog ${n === 1 ? 'hunt' : 'hunts'}`;
}
