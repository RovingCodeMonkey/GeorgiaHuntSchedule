/**
 * Staff API queries (`/api/admin/*`), typed by the API's routes. Every key starts with "admin",
 * so signing out drops them all; every write calls `refreshAfterWrite` so the admin lists and
 * the public search show the change at once.
 */
import type {
  AdminHuntDetailDto,
  AdminHuntDto,
  AdminLandChangeDto,
  AdminLandChangesResponse,
  AdminHuntSearchResponse,
  AdminNearbyReportDto,
  AdminNearbyReportsResponse,
  AdminOverview,
  AdminReportCountResponse,
  AdminReportDto,
  AdminReportPersonDto,
  AdminReportPhotoDto,
  AdminReportsResponse,
  AuditPage,
  CheckReport,
  DataLoad,
  DataLoadSummary,
  DataSourceSummary,
  ErrorBody,
  FeralHogsDto,
  FeralHogSectionDto,
  ImportRun,
  ImportRunSummary,
  ImportSummary,
  LandAmenities,
  LandAntlersDto,
  LandHogListStatus,
  LookupEntry,
  LookupKind,
  ManagedSession,
  ManagedUser,
  PlaceAlias,
  PublicLandDetail,
  SourceCurrent,
  SourceFormInput,
  SourceKey,
  StaffAmenities,
  UserListResponse,
  VerificationReport,
} from '@ga-hunts/api/rpc';
import type { ClashAnswerInput, StaffAntlersInput } from '@ga-hunts/api/antlers';
import type { RoleName } from '@ga-hunts/api/permissions';
import { keepPreviousData, useQuery, type QueryClient, type UseQueryResult } from '@tanstack/react-query';
import type { InferRequestType, InferResponseType } from 'hono/client';
import { ApiError, api, unwrap } from '../api/client';

export type {
  AdminHuntDetailDto,
  AdminHuntDto,
  AdminLandChangeDto,
  AdminLandChangesResponse,
  AdminNearbyReportDto,
  AdminOverview,
  AdminReportCountResponse,
  AdminReportDto,
  AdminReportPersonDto,
  AdminReportPhotoDto,
  AdminReportsResponse,
  AuditPage,
  CheckReport,
  DataLoad,
  DataLoadSummary,
  DataSourceSummary,
  ErrorBody,
  FeralHogsDto,
  FeralHogSectionDto,
  LandAmenities,
  LandAntlersDto,
  LandHogListStatus,
  PlaceAlias,
  SourceCurrent,
  StaffAmenities,
  SourceFormInput,
  SourceKey,
  ImportRun,
  ImportRunSummary,
  LookupEntry,
  LookupKind,
  ManagedSession,
  ManagedUser,
  PublicLandDetail,
  RoleName,
};

export type AdminHuntSearchBody = InferRequestType<typeof api.admin.hunts.search.$post>['json'];
export type HuntCreateBody = InferRequestType<typeof api.admin.hunts.$post>['json'];
export type HuntUpdateBody = InferRequestType<(typeof api.admin.hunts)[':id']['$put']>['json'];
export type PublicLandBody = InferRequestType<(typeof api.admin)['public-lands']['$post']>['json'];
export type LandChangeAddBody = InferRequestType<(typeof api.admin)['land-changes']['$post']>['json'];
export type AuditQuery = InferRequestType<typeof api.admin.audit.$get>['query'];

/** A land's stored shapes, as GET /public-lands/:id/geometries returns them (a GeoJSON FeatureCollection). */
export type LandShapes = InferResponseType<(typeof api.admin)['public-lands'][':id']['geometries']['$get'], 200>;

/** POST /api/admin/imports?format=json: what was stored, plus verification and parser warnings. */
export interface BookletImportResult {
  readonly import: ImportSummary;
  readonly verification?: VerificationReport;
  readonly warnings: readonly unknown[];
}

/** 422 from POST /api/admin/imports when verification failed and force was not ticked. */
export class BookletVerificationError extends ApiError {
  constructor(
    message: string,
    requestId: string | null,
    readonly verification: VerificationReport,
  ) {
    super(message, 422, 'VERIFICATION_FAILED', requestId);
    this.name = 'BookletVerificationError';
  }
}

const id = (n: number): { id: string } => ({ id: String(n) });

export function useOverview(): UseQueryResult<AdminOverview> {
  return useQuery({ queryKey: ['admin', 'overview'], queryFn: () => unwrap(api.admin.overview.$get()) });
}

export function useAdminHunts(body: AdminHuntSearchBody): UseQueryResult<AdminHuntSearchResponse> {
  return useQuery({
    queryKey: ['admin', 'hunts', 'search', body],
    queryFn: () => unwrap(api.admin.hunts.search.$post({ json: body })),
    placeholderData: keepPreviousData,
  });
}

export function useAdminHunt(huntId: number): UseQueryResult<AdminHuntDetailDto> {
  return useQuery({
    queryKey: ['admin', 'hunts', huntId],
    queryFn: () => unwrap(api.admin.hunts[':id'].$get({ param: id(huntId) })),
  });
}

export function useLookups(kind: LookupKind): UseQueryResult<readonly LookupEntry[]> {
  return useQuery({
    queryKey: ['admin', 'lookups', kind],
    queryFn: async () => (await unwrap(api.admin.lookups[':kind'].$get({ param: { kind } }))).entries,
    staleTime: 60_000,
  });
}

/** A land on the staff list: its details plus its feral hog status (staff's mark, the evidence, or unknown). */
export type AdminLandRow = PublicLandDetail & { readonly hogs: LandHogListStatus };

export type FeralHogsBody = InferRequestType<(typeof api.admin)['public-lands'][':id']['feral-hogs']['$put']>['json'];

export function usePublicLands(): UseQueryResult<readonly AdminLandRow[]> {
  return useQuery({
    queryKey: ['admin', 'public-lands'],
    queryFn: async () => (await unwrap(api.admin['public-lands'].$get())).lands,
    staleTime: 60_000,
  });
}

export function usePublicLand(landId: number): UseQueryResult<PublicLandDetail> {
  return useQuery({
    queryKey: ['admin', 'public-lands', landId],
    queryFn: () => unwrap(api.admin['public-lands'][':id'].$get({ param: id(landId) })),
  });
}

export function useLandShapes(landId: number): UseQueryResult<LandShapes> {
  return useQuery({
    queryKey: ['admin', 'public-lands', landId, 'geometries'],
    queryFn: () => unwrap(api.admin['public-lands'][':id'].geometries.$get({ param: id(landId) })),
  });
}

/** A land's feral hog sections: staff's marks, what each resolves to, the hog rows and the evidence. */
export function useLandFeralHogs(landId: number): UseQueryResult<FeralHogsDto> {
  return useQuery({
    queryKey: ['admin', 'public-lands', landId, 'feral-hogs'],
    queryFn: () => unwrap(api.admin['public-lands'][':id']['feral-hogs'].$get({ param: id(landId) })),
  });
}

/** Every New and Expanded flag, the latest hunt year held and its import flags nobody has looked at. */
export function useLandChanges(enabled = true): UseQueryResult<AdminLandChangesResponse> {
  return useQuery({
    queryKey: ['admin', 'land-changes'],
    queryFn: () => unwrap(api.admin['land-changes'].$get()),
    enabled,
  });
}

/** DNR's amenities for a land and staff's own, with the land's version. */
export function useLandAmenities(landId: number): UseQueryResult<LandAmenities> {
  return useQuery({
    queryKey: ['admin', 'public-lands', landId, 'amenities'],
    queryFn: () => unwrap(api.admin['public-lands'][':id'].amenities.$get({ param: id(landId) })),
  });
}

/** A land's trophy antler rows: the list's, the app's own, staff's, and the other lands' scores. */
export function useLandAntlers(landId: number): UseQueryResult<LandAntlersDto> {
  return useQuery({
    queryKey: ['admin', 'public-lands', landId, 'antlers'],
    queryFn: () => unwrap(api.admin['public-lands'][':id'].antlers.$get({ param: id(landId) })),
  });
}

export function useImports(): UseQueryResult<readonly ImportRunSummary[]> {
  return useQuery({
    queryKey: ['admin', 'imports'],
    queryFn: async () => (await unwrap(api.admin.imports.$get())).imports,
  });
}

/** Each hunt year with its stored booklet page pictures, and whether this server draws them. */
export function useBookletPages(): UseQueryResult<BookletPagesResponse> {
  return useQuery({
    queryKey: ['admin', 'booklets'],
    queryFn: async () => unwrap(api.admin.booklets.$get()),
  });
}

export type BookletPagesResponse = InferResponseType<typeof api.admin.booklets.$get, 200>;

/** Where a stored booklet page picture loads from (same origin, so the staff cookie goes along). */
export function bookletPageUrl(season: number, page: number): string {
  return `/api/admin/booklets/${String(season)}/pages/${String(page)}`;
}

export function useImport(importId: number | null): UseQueryResult<ImportRun> {
  return useQuery({
    queryKey: ['admin', 'imports', importId],
    queryFn: () => unwrap(api.admin.imports[':id'].$get({ param: id(importId ?? 0) })),
    enabled: importId !== null,
  });
}

export function useAudit(query: AuditQuery, enabled = true): UseQueryResult<AuditPage> {
  return useQuery({
    queryKey: ['admin', 'audit', query],
    queryFn: () => unwrap(api.admin.audit.$get({ query })),
    placeholderData: keepPreviousData,
    enabled,
  });
}

export function useUsers(): UseQueryResult<UserListResponse> {
  return useQuery({ queryKey: ['admin', 'users'], queryFn: () => unwrap(api.admin.users.$get()) });
}

export function useReportCount(enabled = true): UseQueryResult<AdminReportCountResponse> {
  return useQuery({
    queryKey: ['admin', 'reports', 'count'],
    queryFn: () => unwrap(api.admin.reports.count.$get()),
    enabled,
  });
}

export function useReports(status: 'open' | 'removed' | 'dismissed' | 'all'): UseQueryResult<AdminReportsResponse> {
  return useQuery({
    queryKey: ['admin', 'reports', 'list', status],
    queryFn: () => unwrap(api.admin.reports.$get({ query: { status } })),
  });
}

export function useNearbyReports(status: 'open' | 'dismissed' | 'all'): UseQueryResult<AdminNearbyReportsResponse> {
  return useQuery({
    queryKey: ['admin', 'reports', 'nearby', status],
    queryFn: () => unwrap(api.admin.reports.nearby.$get({ query: { status } })),
  });
}

export function useUserSessions(userId: string | null): UseQueryResult<readonly ManagedSession[]> {
  return useQuery({
    queryKey: ['admin', 'users', userId, 'sessions'],
    queryFn: async () => (await unwrap(api.admin.users[':id'].sessions.$get({ param: { id: userId ?? '' } }))).sessions,
    enabled: userId !== null,
  });
}

/** Every data source with its state; `enabled` false for users who can't read them (the admin menu's count). */
export function useDataSources(enabled = true): UseQueryResult<readonly DataSourceSummary[]> {
  return useQuery({
    queryKey: ['admin', 'data', 'sources'],
    queryFn: () => unwrap(api.admin.data.sources.$get()),
    enabled,
  });
}

export function useSourceLoads(key: SourceKey): UseQueryResult<readonly DataLoadSummary[]> {
  return useQuery({
    queryKey: ['admin', 'data', 'loads', key],
    queryFn: () => unwrap(api.admin.data.sources[':key'].loads.$get({ param: { key }, query: {} })),
  });
}

export function useDataLoad(loadId: number): UseQueryResult<DataLoad> {
  return useQuery({
    queryKey: ['admin', 'data', 'load', loadId],
    queryFn: () => unwrap(api.admin.data.loads[':id'].$get({ param: id(loadId) })),
  });
}

/** The applied load's input a source's form starts from (null: nothing applied yet). */
/** The applied load's input a form starts from (for a seasonal source, that season's). */
/**
 * The input a source's form starts from: the applied load's (of `season` for a seasonal source), or,
 * with `load`, that load's (a staged PDF read staff finish typing).
 */
export function useSourceCurrent(
  key: SourceKey,
  season: number | null = null,
  load: number | null = null,
): UseQueryResult<SourceCurrent> {
  return useQuery({
    queryKey: ['admin', 'data', 'current', key, season, load],
    queryFn: () =>
      unwrap(
        api.admin.data.sources[':key'].current.$get({
          param: { key },
          query: {
            ...(season === null ? {} : { season: String(season) }),
            ...(load === null ? {} : { load: String(load) }),
          },
        }),
      ),
  });
}

export function useAliases(): UseQueryResult<readonly PlaceAlias[]> {
  return useQuery({ queryKey: ['admin', 'data', 'aliases'], queryFn: () => unwrap(api.admin.data.aliases.$get()) });
}

/**
 * Where a load's seed file downloads from (same origin, so the staff cookie goes along): the `part`th
 * of a source with several (`DataSourceSummary.seedFiles`).
 */
export function seedFileUrl(loadId: number, part = 0): string {
  const base = `/api/admin/data/loads/${String(loadId)}/seed`;
  return part === 0 ? base : `${base}?part=${String(part)}`;
}

/** Where a load's archived source file `n` (from 1) downloads from. */
export function sourceFileUrl(loadId: number, n: number): string {
  return `/api/admin/data/loads/${String(loadId)}/files/${String(n)}`;
}

export type AliasBody = InferRequestType<typeof api.admin.data.aliases.$post>['json'];

/** What goes beside an uploaded file: the season, and for a CSV rut map its name, key and link. */
export interface UploadFields {
  readonly season: number | null;
  readonly sourceKey?: string;
  readonly sourceName?: string;
  readonly sourceUrl?: string;
}

/**
 * After a staff write: admin data and every public query that reads hunts or lands are re-read (search, map, filter
 * lists, zone map, area pages, harvest statistics, whose hunt links change with an import).
 */
export async function refreshAfterWrite(queryClient: QueryClient): Promise<void> {
  await Promise.all(
    [
      'admin',
      'hunts',
      'locations',
      'names',
      'filters',
      'zone-map',
      'public-land',
      'harvest-stats',
      'county-notices',
      'marks',
      'friend-marks',
      'hunt-booklet',
    ].map((key) => queryClient.invalidateQueries({ queryKey: [key] })),
  );
}

// ----- writes (thin wrappers, so pages stay declarative) ---------------------------------------

export const adminWrites = {
  createHunt: (json: HuntCreateBody) => unwrap(api.admin.hunts.$post({ json })),
  updateHunt: (huntId: number, json: HuntUpdateBody) =>
    unwrap(api.admin.hunts[':id'].$put({ param: id(huntId), json })),
  deleteHunt: (huntId: number, version: number) =>
    unwrap(api.admin.hunts[':id'].$delete({ param: id(huntId), query: { version: String(version) } })),
  revertHunt: (huntId: number, version: number) =>
    unwrap(api.admin.hunts[':id'].revert.$post({ param: id(huntId), json: { version } })),
  /** Use the newer booklet data waiting on a staff row. */
  acceptPendingImport: (huntId: number, version: number) =>
    unwrap(api.admin.hunts[':id'].pending.accept.$post({ param: id(huntId), json: { version } })),
  /** Keep the staff values; that booklet version isn't offered again. */
  dismissPendingImport: (huntId: number, version: number) =>
    unwrap(api.admin.hunts[':id'].pending.dismiss.$post({ param: id(huntId), json: { version } })),

  /** Stages what staff typed in a source's form (previewed; applied separately). */
  stageForm: (key: SourceKey, season: number | null, input: SourceFormInput) =>
    unwrap(api.admin.data.sources[':key'].form.$post({ param: { key }, json: { season, input } })),

  createLookup: (kind: LookupKind, name: string) =>
    unwrap(api.admin.lookups[':kind'].$post({ param: { kind }, json: { name } })),
  renameLookup: (kind: LookupKind, entryId: number, name: string) =>
    unwrap(api.admin.lookups[':kind'][':id'].$put({ param: { kind, id: String(entryId) }, json: { name } })),
  mergeLookup: (kind: LookupKind, entryId: number, into: number) =>
    unwrap(api.admin.lookups[':kind'][':id'].merge.$post({ param: { kind, id: String(entryId) }, json: { into } })),
  deleteLookup: (kind: LookupKind, entryId: number) =>
    unwrap(api.admin.lookups[':kind'][':id'].$delete({ param: { kind, id: String(entryId) } })),

  createLand: (json: PublicLandBody) => unwrap(api.admin['public-lands'].$post({ json })),
  updateLand: (landId: number, json: PublicLandBody & { version: number }) =>
    unwrap(api.admin['public-lands'][':id'].$put({ param: id(landId), json })),
  deleteLand: (landId: number, version: number) =>
    unwrap(api.admin['public-lands'][':id'].$delete({ param: id(landId), query: { version: String(version) } })),
  uploadShapes: (landId: number, version: number, source: string, geojson: unknown) =>
    unwrap(
      api.admin['public-lands'][':id'].geometries.$put({
        param: id(landId),
        // Validated on the server (closed rings, coordinate ranges, size).
        json: { version, source, geojson: geojson as never },
      }),
    ),
  /** Draws a hunt year's page pictures from its own booklet PDF (refused for any other file); about a minute. */
  attachBookletPdf: (season: number, file: File) =>
    unwrap(api.admin.booklets[':season'].pdf.$post({ param: { season: String(season) }, form: { file } })),
  /** Can take minutes: the server reads the whole booklet. */
  importBooklet: async (
    file: File,
    options: { useLlm: boolean; season: number | null; force?: boolean },
  ): Promise<BookletImportResult> => {
    // The route also serves CSV/XLSX files, so its typed response is a union; format=json is JSON.
    let response: Response;
    try {
      response = await api.admin.imports.$post({
        query: { format: 'json' },
        form: {
          file,
          use_llm: options.useLlm ? 'true' : 'false',
          ...(options.force ? { force: 'true' } : {}),
          ...(options.season === null ? {} : { season_start_year: String(options.season) }),
        },
      });
    } catch {
      throw new ApiError('Could not reach the server. Check your connection and try again.', 0, 'NETWORK', null);
    }
    if (response.ok) return (await response.json()) as BookletImportResult;
    let body: (Partial<ErrorBody> & { verification?: VerificationReport }) | null = null;
    try {
      body = (await response.json()) as Partial<ErrorBody> & { verification?: VerificationReport };
    } catch {
      // Non-JSON error: fall back to status.
    }
    if (response.status === 422 && body?.verification) {
      throw new BookletVerificationError(
        body.error?.message ?? 'Booklet verification failed.',
        body.error?.requestId ?? null,
        body.verification,
      );
    }
    throw new ApiError(
      body?.error?.message ?? `Request failed (${String(response.status)})`,
      response.status,
      body?.error?.code ?? 'HTTP_ERROR',
      body?.error?.requestId ?? null,
    );
  },
  inviteUser: (json: { email: string; name: string; role: RoleName }) => unwrap(api.admin.users.invite.$post({ json })),
  resendInvite: (userId: string) => unwrap(api.admin.users[':id']['resend-invite'].$post({ param: { id: userId } })),
  setUserRole: (userId: string, role: RoleName) =>
    unwrap(api.admin.users[':id'].role.$put({ param: { id: userId }, json: { role } })),
  disableUser: (userId: string, reason: string) =>
    unwrap(api.admin.users[':id'].disable.$post({ param: { id: userId }, json: reason ? { reason } : {} })),
  enableUser: (userId: string) => unwrap(api.admin.users[':id'].enable.$post({ param: { id: userId } })),
  signOutUser: (userId: string) => unwrap(api.admin.users[':id'].sessions.$delete({ param: { id: userId } })),
  deleteUser: (userId: string) => unwrap(api.admin.users[':id'].$delete({ param: { id: userId } })),
  removeReportedMessage: (reportId: number) => unwrap(api.admin.reports[':id'].remove.$post({ param: id(reportId) })),
  dismissReport: (reportId: number) => unwrap(api.admin.reports[':id'].dismiss.$post({ param: id(reportId) })),
  dismissNearbyReport: (reportId: number) =>
    unwrap(api.admin.reports.nearby[':id'].dismiss.$post({ param: id(reportId) })),
  deleteShapes: (landId: number, version: number, source: string) =>
    unwrap(
      api.admin['public-lands'][':id'].geometries.$delete({
        param: id(landId),
        query: { version: String(version), source },
      }),
    ),
  /** Fetches a season (or the whole source) and stages it; can take a minute (the source is asked slowly). */
  fetchLoad: (key: SourceKey, season: number | null) =>
    unwrap(api.admin.data.sources[':key'].fetch.$post({ param: { key }, json: { season } })),
  /** Stages a file staff picked (a source's own format, checked and previewed on the server). */
  uploadLoad: (key: SourceKey, file: File, fields: UploadFields) =>
    unwrap(
      api.admin.data.sources[':key'].upload.$post({
        param: { key },
        form: {
          file,
          ...(fields.season === null ? {} : { season: String(fields.season) }),
          ...(fields.sourceKey ? { source_key: fields.sourceKey } : {}),
          ...(fields.sourceName ? { source_name: fields.sourceName } : {}),
          ...(fields.sourceUrl ? { source_url: fields.sourceUrl } : {}),
        },
      }),
    ),
  /** Runs the source's daily check now (metered like the nightly run; a few an hour). */
  checkSource: (key: SourceKey): Promise<CheckReport> =>
    unwrap(api.admin.data.sources[':key'].check.$post({ param: { key } })),
  applyLoad: (loadId: number) => unwrap(api.admin.data.loads[':id'].apply.$post({ param: id(loadId) })),
  discardLoad: (loadId: number) => unwrap(api.admin.data.loads[':id'].discard.$post({ param: id(loadId) })),
  /** Previews a staged load again (after a new alias, or another load was applied). */
  previewLoad: (loadId: number) => unwrap(api.admin.data.loads[':id'].preview.$post({ param: id(loadId) })),
  /** Answers a staged load's clashes with staff's scores, by land id; earlier answers stay. */
  saveChoices: (loadId: number, choices: Record<string, ClashAnswerInput>) =>
    unwrap(api.admin.data.loads[':id'].choices.$put({ param: id(loadId), json: { choices } })),
  /** Stages an applied load's input again, as a new load. */
  restoreLoad: (loadId: number) => unwrap(api.admin.data.loads[':id'].restore.$post({ param: id(loadId) })),
  createAlias: (json: AliasBody) => unwrap(api.admin.data.aliases.$post({ json })),
  deleteAlias: (aliasId: number, version: number) =>
    unwrap(api.admin.data.aliases[':id'].$delete({ param: id(aliasId), query: { version: String(version) } })),
  /** Staff's own amenities for a land (null: use DNR's again); a re-fetch never changes them. */
  setAmenities: (landId: number, version: number, values: StaffAmenities | null) =>
    values === null
      ? unwrap(
          api.admin['public-lands'][':id'].amenities.$delete({
            param: id(landId),
            query: { version: String(version) },
          }),
        )
      : unwrap(api.admin['public-lands'][':id'].amenities.$put({ param: id(landId), json: { version, ...values } })),
  /** Staff's own trophy score for a land (null: use the list's again). */
  setAntlers: (landId: number, version: number, values: StaffAntlersInput | null) =>
    values === null
      ? unwrap(
          api.admin['public-lands'][':id'].antlers.$delete({ param: id(landId), query: { version: String(version) } }),
        )
      : unwrap(api.admin['public-lands'][':id'].antlers.$put({ param: id(landId), json: { version, ...values } })),
  /** Sets staff's feral hog marks on a land and its sections; the land's hog hunts are rebuilt. */
  setFeralHogs: (landId: number, body: FeralHogsBody) =>
    unwrap(api.admin['public-lands'][':id']['feral-hogs'].$put({ param: id(landId), json: body })),
  /** Shows a published outline staff hid (a staff shape still wins over it). */
  addLandChange: (json: LandChangeAddBody) => unwrap(api.admin['land-changes'].$post({ json })),
  /** Removes a flag from the public site; the next import keeps it removed. */
  dismissLandChange: (changeId: number, version: number) =>
    unwrap(api.admin['land-changes'][':id'].dismiss.$post({ param: id(changeId), json: { version } })),
  restoreLandChange: (changeId: number, version: number) =>
    unwrap(api.admin['land-changes'][':id'].restore.$post({ param: id(changeId), json: { version } })),
  /** Marks an import flag looked at and kept. */
  reviewLandChange: (changeId: number, version: number) =>
    unwrap(api.admin['land-changes'][':id'].review.$post({ param: id(changeId), json: { version } })),
  restoreOutline: (landId: number, version: number) =>
    unwrap(api.admin['public-lands'][':id'].outline.restore.$post({ param: id(landId), json: { version } })),
};
