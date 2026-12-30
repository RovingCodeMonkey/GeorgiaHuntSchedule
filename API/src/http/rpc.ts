/**
 * The API's public type surface for clients (the Web workspace imports this, types only):
 *
 *   import type { ApiRoutes } from '@ga-hunts/api/rpc';
 *   const api = hc<ApiRoutes>('/api');
 *
 * Keep this file type-only so importing it never pulls server code into a bundle.
 */
import type { apiRoutes } from './api.js';

export type ApiRoutes = typeof apiRoutes;

export type {
  AreaCardDto,
  AreaLineDto,
  AreaSearchResponse,
  CalendarDayDto,
  CalendarMonthDto,
  CalendarMonthResponse,
  CalendarMonthsResponse,
  CalendarRangeDto,
  CalendarRangesResponse,
  CalendarResponse,
  CalendarSpanDto,
  FilterOptionsResponse,
  HuntClusterDto,
  HuntDto,
  HuntLandMapDto,
  HuntAntlersDto,
  BuckHistoryDto,
  HuntSearchResponse,
  QuickFilterDto,
  QuickFilterEntryDto,
  QuickFiltersResponse,
  SeasonOverviewDto,
  SeasonOverviewResponse,
  SeasonOverviewRowDto,
} from './dto/hunts.js';
export type {
  PlanApplicationDto,
  PlanBuildResponse,
  PlanHuntDto,
  PlanItemDto,
  PlannedHuntDto,
  PlanOpenDaysDto,
  PlanQuotaHuntDto,
  PlanResolveResponse,
  PlanRutDto,
  PlanTripDto,
} from './dto/plans.js';
export type { LandAntlersDto } from './routes/admin/public-lands.js';
export type { AnimalGroup } from '../domain/animal-groups.js';
export type { AnimalIconKey } from '../domain/calendar.js';
export type { HarvestStatDto, HarvestStatsResponse } from './routes/harvest-stats.js';
export type { SeasonAreasResponse, SeasonPageResponse } from './routes/seasons.js';
export type { SeasonArea, SeasonDays, SeasonLine, SeasonPage, ZoneTable } from '../domain/season-pages.js';
export type { PublicLandDto } from './routes/public-lands.js';
export type { LandMapFeature, LandOutlinesResponse } from '../services/public-lands.js';
export type {
  CellValue,
  DataLoad,
  DataLoadSummary,
  DataSourceSummary,
  LoadOrigin,
  LoadPreview,
  LoadStatus,
  LooseMatch,
  PlaceAlias,
  RowChange,
  SourceCurrent,
  SourceFormInput,
  SourceKey,
} from '../domain/data-sources.js';
export type { BadgeKind, CheckOutcome, CheckReport, SourceBadge } from '../domain/data-checks.js';
export type { RutResponse, RutSourceDto } from './routes/rut.js';
export type { CountyNoticeDto, CountyNoticesResponse } from './routes/notices.js';
export type { NoticeKind, PlaceNotice } from '../domain/notices.js';
export type {
  BearRegion,
  CountyHarvestAnimal,
  CountyHarvestResponse,
  HarvestLevel,
  NearbyBearHarvest,
  NearbyHarvest,
  NearbyTurkeyHarvest,
  PhysioRegion,
  SeasonHarvestDto,
  SpringHarvestDto,
} from '../domain/county-harvest.js';
export type { LandRut, RutCounty, RutPart, RutStageDates, RutStageKey } from '../domain/rut.js';
export type { DnrInfo, LandAmenities, StaffAmenities, StoredStaffAmenities } from '../domain/wma-info.js';
export type { LandOutlineDto, OutlineBasis, OutlineSource, StoredLandOutline } from '../domain/land-outlines.js';
export type { AreaKind, LandAreaDto } from '../domain/land-areas.js';
export type {
  BookletExcerpt,
  BookletExcerptDto,
  ExcerptIcon,
  ExcerptLine,
  ExcerptLineKind,
  HuntBookletDto,
  LandBookletDto,
  ListingExcerpt,
  TableExcerpt,
  TableExcerptRow,
} from '../domain/booklet.js';
export type {
  HuntAcornsDto,
  LandMastDto,
  MastColumn,
  MastEcoregion,
  MastRating,
  MastRatings,
  MastRegionDto,
  MastRelation,
  MastRouteDto,
} from '../domain/mast.js';
export type { HarvestImportSummary, WmaMatchMethod } from '../domain/harvest.js';
export type { HogRuleDto, LandFeralHogsDto } from '../domain/feral-hogs.js';
export type {
  CorpsHunt,
  CorpsLandsSeed,
  CorpsProject,
  CorpsProjectDto,
  HuntCorpsDto,
  LandCorpsDto,
  PermitNeed,
} from '../domain/corps.js';
export type { AdminLandChangeDto, LandChangeDto, LandChangeRowDto } from '../services/land-changes.js';
export type { LandChangeKind, LandChangeOrigin } from '../domain/land-changes.js';
export type { AdminLandChangesResponse } from './routes/admin/land-changes.js';
export type { HuntLocationFeature, HuntLocationProperties, HuntLocations } from '../services/hunt-search.js';
export type { FilterOptions, HuntSortKey, NearbyLand } from '../domain/stores.js';
export type { LocationType, SpecificationTag } from '../domain/hunt.js';
export type { SearchScope } from '../domain/vocabulary.js';
export type { CountyFeature, CountyProperties, MapLayer, MapLayerKind, ZoneMapResponse } from '../domain/zone-map.js';
export type { ErrorBody } from './middleware/error-handler.js';
export type { AuthPublicConfig, ManagedSession, ManagedUser, SignInProvider, UserStatus } from '../domain/auth.js';
export type {
  AdminNearbyReportDto,
  AdminNearbyReportsResponse,
  AdminReportCountResponse,
  AdminReportDto,
  AdminReportPersonDto,
  AdminReportPhotoDto,
  AdminReportsResponse,
} from './routes/admin/reports.js';
export type { UserListResponse, UserSessionsResponse } from './routes/admin/users.js';
export type { MeNotices, MeResponse, MeUser, TripNowDto } from './routes/auth.js';
export type {
  AssistantLastChangeDto,
  LinkedAssistantDto,
  MyAssistantsResponse,
  UndoAssistantChangeResponse,
  UnlinkAssistantResponse,
} from './routes/assistants.js';
export type {
  BulkMarksResponse,
  FreeDaysResponse,
  HuntMarkDto,
  MyMarksResponse,
  MyProfileResponse,
  MySettingsResponse,
  PreviousMarkDto,
  SavedSearchResponse,
} from './routes/me.js';
export type { NotificationsResponse } from './routes/push.js';
export type { HomeShortcutDto, HomeShortcutResponse, NewHomeShortcutResponse } from './routes/home-shortcut.js';
export type { PushPayload } from '../domain/push.js';
export type { SavedSearch, SavedSearchPage } from '../domain/saved-search.js';
export type {
  FriendCandidateDto,
  FriendDto,
  FriendInviteResponse,
  FriendLinkDto,
  FriendMarkDto,
  FriendMarksResponse,
  FriendRequestResponse,
  FriendSearchResponse,
  FriendsResponse,
} from './routes/friends.js';
export type { FriendRelation } from '../domain/friends.js';
export type { HuntInviteDto, HuntInvitesResponse, InviteHuntDto } from './routes/invites.js';
export type { HuntInviteStatus } from '../domain/invites.js';
export type {
  TripChangesResponse,
  TripCheckInResponse,
  TripDto,
  TripFollowerDto,
  TripFollowingDto,
  TripMessageResponse,
  TripPersonDto,
  TripPhotoListItemDto,
  TripPhotosResponse,
  TripPhotoUploadResponse,
  TripPlanDto,
  TripReportResponse,
  TripResponse,
  TripSeenResponse,
  TripStaleBody,
  TripSummaryDto,
  TripsResponse,
} from './routes/trips.js';
export type { TripFollowerAddedResponse, TripFollowingResponse } from './routes/trip-followers.js';
export type { FollowDto, FollowHeardResponse, FollowPlanDto, FollowResponse } from './routes/follow-dto.js';
export type { AnswerQuestionResponse, AnswerSavedResponse } from './routes/answers.js';
export type {
  TripContactDto,
  TripEventDto,
  TripHuntDto,
  TripLateDto,
  TripNearbyAskDto,
  TripPhotoDto,
  TripPlaceDto,
  TripQuestionDto,
  TripSightingDto,
  TripStatusDto,
  TripVehicleDto,
} from './routes/trip-now-dto.js';
export type {
  NearbyAnswerResponse,
  NearbyAskCreateResponse,
  NearbyAskPreviewDto,
  NearbyAskResponse,
  NearbyAskViewDto,
  NearbyReportResponse,
  NearbyStopResponse,
} from './routes/nearby.js';
export type {
  CheckInBody,
  CheckInWhat,
  DueAnswer,
  FollowerBody,
  HeardBody,
  MessageBody,
  ReportMessageBody,
  TripEventKind,
  TripSeenBody,
  TripStateKind,
} from '../domain/trip-events.js';
export type {
  TripAudience,
  TripItemKind,
  TripMemberStatus,
  TripPinKind,
  TripRole,
  TripSeenBy,
  TripStay,
} from '../domain/trips.js';
export type { HuntMark, MarkView } from '../domain/marks.js';
export type { DayRange } from '../domain/mark-days.js';
export type {
  AdminHuntDetailDto,
  AdminHuntDto,
  AdminHuntSearchResponse,
  HuntValuesDto,
  PendingImportDto,
} from './routes/admin/hunts.js';
export type { ImportRunSummary } from './routes/admin/imports.js';
export type { BookletPagesDto, BookletPagesYearDto } from '../domain/booklet-pages.js';
export type {
  BookletImportResult,
  BookletPicturesResult,
  Job,
  JobKind,
  JobList,
  JobOf,
  JobProgress,
  JobRowFormat,
  JobStep,
  LandOutlinesResult,
} from '../domain/jobs.js';
export type { AreaSummary, VerificationCheck, VerificationReport } from '../domain/verification.js';
export type { FeralHogsDto, FeralHogSectionDto } from './routes/admin/public-lands.js';
export type { LandHogListStatus } from '../services/feral-hogs.js';
export type { HogMarkStatus, HogStatusSource } from '../domain/feral-hogs.js';
export type { AdminOverview, AuditPage } from './routes/admin/index.js';
export type {
  AuditEntry,
  GeometrySummary,
  HuntOrigin,
  ImportRun,
  ImportSummary,
  LookupEntry,
  LookupKind,
  PublicLandDetail,
  SeasonStats,
} from '../domain/stores.js';
