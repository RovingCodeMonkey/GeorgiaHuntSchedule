import type {
  AdminHuntDetailDto,
  HuntValuesDto,
  ImportRunSummary,
  Job,
  JobKind,
  JobOf,
  LandAntlersDto,
  LookupEntry,
  ManagedUser,
  PublicLandDetail,
} from '@ga-hunts/api/rpc';
import { http, HttpResponse } from 'msw';

/** A hunt as the staff API returns it (the detail shape; list rows ignore `pending_import`). */
export function adminHunt(overrides: Partial<AdminHuntDetailDto> = {}): AdminHuntDetailDto {
  return {
    id: 7,
    season_start_year: 2026,
    import_id: 1,
    public_land_id: 3,
    location_type: 'WMA',
    location_name: 'Allatoona WMA',
    counties: ['Bartow'],
    animal: 'Deer',
    weapon_type: 'Archery',
    start_date: '2026-09-12',
    end_date: '2026-10-16',
    specifications: ['Quota'],
    specifications_text: 'Quota; Quota: 30',
    bag_limit_notes: '',
    source_page: 34,
    source_text: 'Sept. 12-Oct. 16',
    distance_miles: null,
    last_season: null,
    last_hunters: null,
    last_harvest: null,
    last_success: null,
    avg_success: null,
    avg_seasons: null,
    avg_first_season: null,
    rut: null,
    notices: [],
    nearby_harvest: null,
    acorns: null,
    hog_rule: null,
    has_excerpt: false,
    corps: null,
    land_change: null,
    land_map: null,
    antlers: null,
    buck_history: null,
    origin: 'import',
    version: 1,
    edited_at: null,
    edited_by: null,
    revertible: false,
    has_pending_import: false,
    pending_import: null,
    booklet: null,
    booklet_pages: null,
    ...overrides,
  };
}

/** Booklet values equal to `adminHunt()`'s, as a waiting import carries them. */
export function pendingValues(overrides: Partial<HuntValuesDto> = {}): HuntValuesDto {
  return {
    location_type: 'WMA',
    location_name: 'Allatoona WMA',
    counties: ['Bartow'],
    animal: 'Deer',
    weapon_type: 'Archery',
    start_date: '2026-09-12',
    end_date: '2026-10-16',
    specifications: ['Quota', 'Quota: 30'],
    bag_limit_notes: '',
    source_page: 34,
    source_text: 'Sept. 12-Oct. 16',
    public_land_id: 3,
    ...overrides,
  };
}

export const LAND: PublicLandDetail = {
  id: 3,
  name: 'Allatoona WMA',
  nameKey: 'ALLATOONA WMA',
  locationType: 'WMA',
  zones: [],
  counties: ['Bartow'],
  position: { lat: 34.2, lon: -84.7 },
  geometries: [{ source: 'csv', kind: 'Point', count: 1 }],
  hunts: 12,
  version: 1,
  outline: null,
  origin: 'owner',
};

export const ANIMALS: LookupEntry[] = [
  { id: 1, name: 'Deer', hunts: 500, publicLands: 90 },
  { id: 2, name: 'Feral Hog', hunts: 40, publicLands: 20 },
  { id: 3, name: 'Hog', hunts: 2, publicLands: 1 },
];

export const IMPORTS: ImportRunSummary[] = [
  {
    id: 4,
    seasonStartYear: 2026,
    sourceFile: '2026-2027 Regs.pdf',
    fileSha256: 'abc',
    importedAt: '2026-11-30T15:00:00.000Z',
    rowsInserted: 10,
    rowsReplaced: 2,
    rowsUpdated: 1088,
    llmCalls: 0,
    warningCount: 1,
  },
];

/** A background job, waiting to start unless told otherwise. */
export function staffJob<K extends JobKind>(kind: K, overrides: Partial<JobOf<K>> = {}): Job {
  return {
    id: 21,
    kind,
    key: kind === 'land-outlines' ? 'all' : '2026',
    status: 'queued',
    fileName: kind === 'land-outlines' ? null : '2026-2027 Regs.pdf',
    progress: null,
    result: null,
    error: null,
    createdAt: new Date().toISOString(),
    startedAt: null,
    finishedAt: null,
    ...overrides,
  } as Job;
}

/** A land's trophy antlers: by default only the app's estimate (118″). */
export function landAntlers(overrides: Partial<LandAntlersDto> = {}): LandAntlersDto {
  const estimate = { score_eighths: 944, non_typical: false, method: null, kind: 'estimate' as const };
  return {
    version: 1,
    listed: null,
    calculated: { ...estimate, landId: 3, sourceName: null },
    staff: null,
    effective: { ...estimate, source: 'calculated' },
    listedAt: '2026-12-22T15:00:00.000Z',
    otherScores: [1300, 1200, 1080, 900],
    limits: { min: 480, max: 2080 },
    ...overrides,
  };
}

/** The reads every admin page makes (lists for pickers, seasons, history). */
export function adminReadHandlers() {
  return [
    http.get('*/api/hunts/filters', () =>
      HttpResponse.json({
        seasons: [2025, 2026],
        locationTypes: ['WMA'],
        locationNames: ['Allatoona WMA'],
        animals: ['Deer'],
        weaponTypes: ['Archery'],
        specifications: ['Quota'],
        dateRange: { min: null, max: null },
        publicLands: [],
      }),
    ),
    http.get('*/api/admin/lookups/:kind', ({ params }) =>
      HttpResponse.json({ kind: params.kind, entries: params.kind === 'animal' ? ANIMALS : [] }),
    ),
    http.get('*/api/admin/public-lands', () => HttpResponse.json({ lands: [LAND] })),
    // A land's amenities: DNR doesn't list it, staff set nothing.
    http.get('*/api/admin/public-lands/:id/amenities', () => HttpResponse.json({ version: 1, dnr: null, staff: null })),
    // Its trophy antlers: no list row, no staff score, the app's estimate.
    http.get('*/api/admin/public-lands/:id/antlers', () => HttpResponse.json(landAntlers())),
    http.get('*/api/admin/audit', () => HttpResponse.json({ total: 0, limit: 20, offset: 0, entries: [] })),
    http.get('*/api/admin/imports', () => HttpResponse.json({ imports: IMPORTS })),
    http.get('*/api/admin/jobs', () => HttpResponse.json({ jobs: [] })),
    http.get('*/api/admin/booklets', () =>
      HttpResponse.json({ years: [{ season: 2026, pages: 0, file: '2026-2027 Regulations.pdf' }], drawing: true }),
    ),
    // The admin menu counts sources waiting for review.
    http.get('*/api/admin/data/sources', () => HttpResponse.json([])),
    // The admin menu counts the latest booklet's land flags nobody has looked at.
    http.get('*/api/admin/land-changes', () => HttpResponse.json({ changes: [], latestSeason: 2026, unreviewed: 0 })),
    // The admin menu counts open reported messages.
    http.get('*/api/admin/reports/count', () => HttpResponse.json({ open: 0 })),
    http.get('*/api/admin/reports/nearby', () => HttpResponse.json({ reports: [] })),
    http.get('*/api/admin/imports/:id', () =>
      HttpResponse.json({ ...IMPORTS[0], warnings: ['Kept staff-edited hunt #7 (Allatoona WMA, Deer, Archery)'] }),
    ),
  ];
}

export function managedUser(overrides: Partial<ManagedUser> = {}): ManagedUser {
  return {
    id: 'u1',
    email: 'staff@example.org',
    name: 'Sam Staff',
    role: 'admin',
    status: 'active',
    disabledReason: null,
    emailVerified: true,
    mfaEnrolled: true,
    signInMethods: ['password'],
    createdAt: '2026-11-01T12:00:00.000Z',
    ...overrides,
  };
}
