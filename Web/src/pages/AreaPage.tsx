import '@mantine/core/styles/Tabs.layer.css';
import {
  Badge,
  Box,
  Button,
  Center,
  Container,
  Group,
  Loader,
  ScrollArea,
  Skeleton,
  Stack,
  Tabs,
  Text,
  Title,
} from '@mantine/core';
import { IconDirections, IconList, IconSparkles } from '@tabler/icons-react';
import { areaParam, areaPath, areaTitle, parseLandId } from '@ga-hunts/api/addresses';
import { getRouteApi, useRouter } from '@tanstack/react-router';
import { lazy, Suspense, useEffect, useMemo, type JSX } from 'react';
import { SEARCH_LINK, STATE } from '../app/addresses';
import { ApiError, type HuntDto, type PublicLandDto } from '../api/client';
import {
  useAreaHarvest,
  useAreaLand,
  useHarvestStats,
  useHuntSearch,
  useLandBooklet,
  useSeasons,
} from '../api/queries';
import { isPausedWithoutData } from '../api/queryState';
import { AREA_TAB_LABELS, AREA_TABS, type AreaSearch } from '../area/schema';
import { archeryScope, ARCHERY_SCOPE_NOTES, type ArcheryScope } from '../area/archery';
import { outlineNote } from '../area/outline';
import { expandedHarvestNote, landChangeForSeason, landChangeTitle } from '../lands/changes';
import { LandChangeDetail } from '../components/results/LandChangeBadge';
import {
  areaHogHuntsBody,
  areaHuntsBody,
  areaSearchLink,
  bookletPages,
  bookletPagesLabel,
  directionsUrl,
} from '../area/seasons';
import { AnchorLink } from '../components/AnchorLink';
import { AreaDnrInfo } from '../components/area/AreaDnrInfo';
import { AreaCorps } from '../components/corps/CorpsProject';
import { AreaZonesLegend } from '../components/area/AreaZonesLegend';
import { AreaFeralHogs } from '../components/area/AreaFeralHogs';
import { AreaHarvest } from '../components/area/AreaHarvest';
import { AreaNotes } from '../components/area/AreaNotes';
import { ArcheryOnlyBadge } from '../components/results/TagBadges';
import { AreaBooklet } from '../components/area/AreaBooklet';
import { AreaRut } from '../components/area/AreaRut';
import { AreaTrophy } from '../components/area/AreaTrophy';
import { useRecommendOptions } from '../search/useSearchState';
import { AreaAcorns } from '../components/mast/Acorns';
import { showsMast } from '../mast/mast';
import { AreaSeasons } from '../components/area/AreaSeasons';
import { NoticeBanner } from '../components/notices/NoticeBadges';
import { noticesForAnimals } from '../notices/notices';
import { showsRut } from '../area/rut';
import { SeasonTimeline } from '../components/area/SeasonTimeline';
import { ButtonLink } from '../components/ButtonLink';
import { EmptyState } from '../components/EmptyState';
import { OfficialNote } from '../components/OfficialNote';
import { ReportProblem } from '../components/ReportProblem';
import { OfflineUnavailableState } from '../components/OfflineUnavailableState';
import { BackShell } from '../components/layout/BackShell';
import layout from '../components/layout/layout.module.css';
import { SeasonSelect } from '../components/layout/SeasonSelect';
import { ShowAllHuntsButton, ShowIgnoredButton } from '../components/marks/ShowMarks';
import { useBreakpoints } from '../components/layout/useBreakpoints';
import { QueryErrorAlert } from '../components/QueryErrorAlert';
import { useDocumentTitle, useWholeTitle } from '../hooks/useDocumentTitle';
import { useFullscreenMapDialog } from '../hooks/useFullscreenMapDialog';
import { typeBadgeProps } from '../map/typeBadge';
import { markedOnlySentence, markVisible, toggleShowMark } from '../marks/marks';
import { useMarkLookup, useMarksParam, useShowMarks } from '../marks/useMarks';
import { countiesLabel, countLabel, seasonLabel } from '../search/format';
import { todayIso } from '../search/when';
import { countUse } from '../stats/count';
import { useCountPage } from '../stats/useCountPage';
import classes from './AreaPage.module.css';

// MapLibre is large: load it only here, and only once the land is known.
const AreaMap = lazy(() => import('../components/area/AreaMap'));

const route = getRouteApi('/hunt/$state/area/$area');

/**
 * One public land: its map, this hunt year's seasons on a timeline and as a list, DNR's harvest
 * figures season by season, and the booklet's notes. Reached from hunt cards and the table, the
 * map popup, and harvest results.
 */
export function AreaPage(): JSX.Element {
  const id = parseLandId(route.useParams().area);
  return id === null ? <NotFoundPage /> : <AreaView key={id} id={id} />;
}

function AreaView({ id }: { readonly id: number }): JSX.Element {
  const search = route.useSearch();
  const navigate = route.useNavigate();
  const { isDesktop } = useBreakpoints();
  const tab = search.tab ?? 'seasons';
  const { expanded: isMapExpanded, toggle: toggleMap, dialogProps } = useFullscreenMapDialog();

  const land = useAreaLand(id);
  const trophyAnimals = useRecommendOptions()?.trophyAnimals ?? [];
  // The address carries the land's current name: one without it, or with an old one, is corrected in place.
  const { area } = route.useParams();
  const current = land.data ? areaParam(id, land.data.name) : area;
  const router = useRouter();
  useEffect(() => {
    // Someone who already tapped a link away (its page still loading) must not be pulled back here.
    if (current === area || router.latestLocation.pathname !== areaPath(STATE, area)) return;
    void navigate({
      params: (prev) => ({ ...prev, area: current }),
      search: true,
      hash: true,
      replace: true,
      resetScroll: false,
    });
  }, [area, current, navigate, router]);
  useCountPage(land.data ? areaPath(STATE, current) : null);
  const seasons = useSeasons();
  const huntYears = seasons.data ?? [];
  const latest = huntYears.at(-1) ?? null;
  // A year we have no booklet for (an old or edited link) falls back to the latest, as the search page does.
  const season = search.season !== undefined && huntYears.includes(search.season) ? search.season : latest;
  useWholeTitle(land.data && !seasons.isPending ? areaTitle(land.data.name, season) : null);
  // The account's "My marks" choice applies here too (a note says so). Ignored hunts are fetched as
  // well and hidden here, so the page can say how many it hides.
  const show = useShowMarks();
  const marksParam = useMarksParam();
  const marked = useMemo(() => (marksParam ? toggleShowMark(marksParam, 'ignored', true) : undefined), [marksParam]);
  const { statusOf } = useMarkLookup();
  const markedOnly = markedOnlySentence(show);
  const body = useMemo(() => (season === null ? null : areaHuntsBody(id, season, marked)), [id, season, marked]);
  const hunts = useHuntSearch(body);
  // While another year loads, the query keeps the previous year's hunts: never show them under the new year.
  const huntData = hunts.isPlaceholderData ? undefined : hunts.data;
  // The hog hunts DNR's rule makes are left out of the seasons; their own section searches them.
  const hogAnimal = land.data?.feralHogs.animal;
  const hogBody = useMemo(
    () => (season === null || hogAnimal === undefined ? null : areaHogHuntsBody(id, season, hogAnimal, marked)),
    [id, season, hogAnimal, marked],
  );
  const hogHunts = useHuntSearch(hogBody);
  const hogData = hogHunts.isPlaceholderData ? undefined : hogHunts.data;
  // Harvest only loads when its tab is open: every season DNR published, then this land's rows.
  const harvestSeasons = useHarvestStats(undefined, tab === 'harvest');
  const harvest = useAreaHarvest(id, tab === 'harvest' ? harvestSeasons.data?.seasons : undefined);
  // The booklet's own listings for the Notes tab; years without them keep the notes list.
  const booklet = useLandBooklet(id, season ?? undefined, tab === 'notes');
  const today = todayIso();
  const update = (patch: Partial<AreaSearch>): void => {
    void navigate({ search: (prev) => ({ ...prev, ...patch }), replace: true });
  };

  if (land.error) {
    if (land.error instanceof ApiError && land.error.status === 404) return <NotFoundPage />;
    return (
      <BackShell
        title="Area"
        body={
          <Container size="sm" py="xl">
            <QueryErrorAlert
              title="Could not load this area"
              error={land.error}
              onRetry={() => {
                void land.refetch();
              }}
            />
          </Container>
        }
      />
    );
  }
  if (isPausedWithoutData(land)) {
    return (
      <BackShell
        title="Area"
        body={
          <Container size="sm" py="xl">
            <OfflineUnavailableState
              onRetry={() => {
                void land.refetch();
              }}
            />
          </Container>
        }
      />
    );
  }
  const harvestError = harvestSeasons.error ?? harvest.error;
  const harvestPaused = isPausedWithoutData(harvestSeasons) || isPausedWithoutData(harvest);
  const seasonsOrHuntsError = seasons.error ?? hunts.error;
  const seasonsOrHuntsPaused = isPausedWithoutData(seasons) || isPausedWithoutData(hunts);
  const expandedNote = land.data ? expandedHarvestNote(land.data.changes) : null;

  const fetched = huntData?.hunts ?? [];
  const visible = (h: HuntDto): boolean => markVisible(show, statusOf(h.id));
  const huntList = fetched.filter(visible);
  const hogList = hogData?.hunts.filter(visible);
  const ignoredHidden = fetched.length - huntList.length;
  const yearPicker = (
    <SeasonSelect
      seasons={huntYears}
      season={season}
      label="Hunt year"
      onChange={(next) => {
        update({ season: next === latest ? undefined : next });
      }}
    />
  );

  const map = land.data ? (
    <Suspense
      fallback={
        <Center h="100%">
          <Loader role="status" aria-label="Loading map" />
        </Center>
      }
    >
      <AreaMap key={land.data.id} land={land.data} expanded={isMapExpanded} onToggleExpand={toggleMap} />
    </Suspense>
  ) : (
    <Skeleton h="100%" radius={0} />
  );

  const content = (
    <Stack gap="md" p={{ base: 'sm', sm: 'md' }} className={layout.safeBottom}>
      {land.data ? (
        <Summary
          land={land.data}
          season={season}
          huntCount={huntData ? huntData.total - ignoredHidden : undefined}
          pages={huntList}
          archery={archeryScope(huntList)}
        />
      ) : (
        <Skeleton h={90} />
      )}
      {land.data && huntData && (
        <NoticeBanner
          notices={noticesForAnimals(
            land.data.notices,
            huntList.map((h) => h.animal),
          )}
        />
      )}
      {markedOnly && (
        <Group gap="xs" justify="space-between" wrap="wrap" role="note">
          <Text size="sm" c="dimmed">
            {markedOnly}
          </Text>
          <ShowAllHuntsButton />
        </Group>
      )}
      {ignoredHidden > 0 && (
        <Group gap="xs" justify="space-between" wrap="wrap" role="note">
          <Text size="sm" c="dimmed">
            {ignoredHidden === 1 ? '1 ignored hunt hidden' : `${String(ignoredHidden)} ignored hunts hidden`}
          </Text>
          <ShowIgnoredButton force />
        </Group>
      )}
      <Tabs
        value={tab}
        onChange={(value) => {
          const next = AREA_TABS.find((t) => t === value);
          if (next) update({ tab: next === 'seasons' ? undefined : next });
        }}
        keepMounted={false}
      >
        <Tabs.List aria-label="Area sections">
          {AREA_TABS.map((t) => (
            <Tabs.Tab key={t} value={t}>
              {AREA_TAB_LABELS[t]}
            </Tabs.Tab>
          ))}
        </Tabs.List>
        <Tabs.Panel value="seasons" pt="md">
          {seasonsOrHuntsError ? (
            <QueryErrorAlert
              title="Could not load the seasons"
              error={seasonsOrHuntsError}
              onRetry={() => {
                if (seasons.error) void seasons.refetch();
                if (hunts.error) void hunts.refetch();
              }}
            />
          ) : seasonsOrHuntsPaused ? (
            <OfflineUnavailableState
              onRetry={() => {
                if (isPausedWithoutData(seasons)) void seasons.refetch();
                if (isPausedWithoutData(hunts)) void hunts.refetch();
              }}
            />
          ) : !huntData || !land.data || season === null ? (
            <Skeleton h={160} />
          ) : (
            <Stack gap="md">
              <SeasonTimeline
                season={season}
                hunts={huntList}
                today={today}
                linkSeason={season === latest ? undefined : season}
              />
              {huntList.some((h) => trophyAnimals.includes(h.animal)) && (
                <AreaTrophy trophy={land.data.trophy} hunts={huntList} />
              )}
              {showsRut(land.data.rut, huntList) && (
                <AreaRut rut={land.data.rut} season={season} hunts={huntList} today={today} />
              )}
              {showsMast(land.data.mast, season) && <AreaAcorns mast={land.data.mast} />}
              <AreaSeasons landId={id} landName={land.data.name} season={season} hunts={huntList} today={today} />
              {hogHunts.error ? (
                <QueryErrorAlert
                  title="Could not load feral hog seasons"
                  error={hogHunts.error}
                  onRetry={() => {
                    void hogHunts.refetch();
                  }}
                />
              ) : (
                hogList && <AreaFeralHogs land={land.data} season={season} hunts={hogList} />
              )}
            </Stack>
          )}
        </Tabs.Panel>
        <Tabs.Panel value="harvest" pt="md">
          {expandedNote && (
            <Text size="sm" c="dimmed" mb="sm">
              {expandedNote}
            </Text>
          )}
          {harvestError ? (
            <QueryErrorAlert
              title="Could not load the harvest figures"
              error={harvestError}
              onRetry={() => {
                if (harvestSeasons.error) void harvestSeasons.refetch();
                else void harvest.refetch();
              }}
            />
          ) : harvestPaused ? (
            <OfflineUnavailableState
              onRetry={() => {
                if (isPausedWithoutData(harvestSeasons)) void harvestSeasons.refetch();
                else void harvest.refetch();
              }}
            />
          ) : (
            <AreaHarvest
              landId={id}
              stats={harvest.data?.stats ?? []}
              seasons={harvestSeasons.data?.seasons ?? []}
              loading={
                harvestSeasons.isLoading || (harvest.isLoading && (harvestSeasons.data?.seasons.length ?? 0) > 0)
              }
              animal={search.animal}
              bear={huntList.some((h) => h.animal === 'Bear') ? (land.data?.nearbyHarvest.bear ?? null) : null}
              turkey={huntList.some((h) => h.animal === 'Turkey') ? (land.data?.nearbyHarvest.turkey ?? null) : null}
              onAnimalChange={(animal) => {
                update({ animal: animal === 'Deer' ? undefined : animal });
              }}
            />
          )}
        </Tabs.Panel>
        <Tabs.Panel value="notes" pt="md">
          {booklet.error ? (
            <Stack gap="sm">
              <QueryErrorAlert
                title="Could not load booklet excerpt"
                error={booklet.error}
                onRetry={() => {
                  void booklet.refetch();
                }}
              />
              {huntData && <AreaNotes hunts={huntList} />}
            </Stack>
          ) : booklet.data && booklet.data.excerpts.length > 0 ? (
            <AreaBooklet booklet={booklet.data} />
          ) : seasonsOrHuntsError ? (
            <QueryErrorAlert
              title="Could not load area notes"
              error={seasonsOrHuntsError}
              onRetry={() => {
                if (seasons.error) void seasons.refetch();
                if (hunts.error) void hunts.refetch();
              }}
            />
          ) : seasonsOrHuntsPaused ? (
            <OfflineUnavailableState
              onRetry={() => {
                if (isPausedWithoutData(seasons)) void seasons.refetch();
                if (isPausedWithoutData(hunts)) void hunts.refetch();
              }}
            />
          ) : booklet.isLoading || !huntData ? (
            <Skeleton h={120} />
          ) : (
            <AreaNotes hunts={huntList} />
          )}
        </Tabs.Panel>
      </Tabs>
      <Group gap="xs" justify="space-between" wrap="wrap">
        <OfficialNote />
        {land.data && <ReportProblem about={{ area: land.data.name, landId: id, season }} size="xs" />}
      </Group>
    </Stack>
  );

  // Expanded (any screen size), the map fills the window as a dialog; Escape or its button shrinks it back.
  const expandedProps = dialogProps(land.data ? `${land.data.name} map` : 'Area map');

  return (
    <BackShell
      title={land.data?.name ?? ''}
      actions={yearPicker}
      fillViewport={isDesktop}
      body={
        isDesktop ? (
          <Box className={classes.split}>
            <Box className={isMapExpanded ? classes.expandedMap : classes.splitMap} {...expandedProps}>
              {map}
            </Box>
            <ScrollArea className={classes.splitContent} type="auto">
              {content}
            </ScrollArea>
          </Box>
        ) : (
          <>
            <Box className={isMapExpanded ? classes.expandedMap : classes.stackedMap} {...expandedProps}>
              {map}
            </Box>
            {content}
          </>
        )
      }
    />
  );
}

/** Type badge, counties, how many seasons and booklet pages, DNR's facilities and links; Directions and the search. */
function Summary({
  land,
  season,
  huntCount,
  pages,
  archery,
}: {
  readonly land: PublicLandDto;
  readonly season: number | null;
  readonly huntCount: number | undefined;
  readonly pages: readonly { source_page: number }[];
  /** Whether the season's hunts here are in an archery-only area (`archeryScope`). */
  readonly archery: ArcheryScope | null;
}): JSX.Element {
  const counties = countiesLabel(land.counties);
  const booklet = bookletPagesLabel(bookletPages(pages));
  const boundary = outlineNote(land.outlineSource);
  const change = season === null ? null : landChangeForSeason(land.changes, season);
  // The hand-collected access point when it fits the outline, else the outline's own pin.
  const directionsTo = land.access ?? land.point;
  return (
    <Stack gap="xs">
      <Title order={2} size="h3" style={{ overflowWrap: 'anywhere' }}>
        {land.name}
      </Title>
      <Group gap="xs" wrap="wrap">
        {land.locationType && <Badge {...typeBadgeProps(land.locationType)}>{land.locationType}</Badge>}
        {archery && <ArcheryOnlyBadge size="sm" />}
        {land.feralHogs.status === 'yes' && (
          <Badge color="grape" variant="light">
            Feral hogs
          </Badge>
        )}
        {counties && (
          <Text size="sm" c="dimmed">
            {counties}
          </Text>
        )}
      </Group>
      {season !== null && huntCount !== undefined && (
        <Text size="sm" c="dimmed">
          {countLabel(huntCount, 'season')} in {seasonLabel(season)}
          {booklet && ` · ${booklet}`}
        </Text>
      )}
      {archery && (
        <Text size="sm" c="dimmed">
          {ARCHERY_SCOPE_NOTES[archery]}
        </Text>
      )}
      {change && (
        <Group gap={6} wrap="nowrap" align="flex-start">
          <IconSparkles size={18} aria-hidden style={{ flexShrink: 0 }} />
          <Stack gap={2}>
            <Text size="sm" fw={600}>
              {landChangeTitle(change)}
            </Text>
            <LandChangeDetail change={change} />
          </Stack>
        </Group>
      )}
      {boundary && (
        <Text size="xs" c="dimmed">
          {boundary}
        </Text>
      )}
      <AreaZonesLegend areas={land.areas} outline={land.outlineSource} />
      <AreaDnrInfo info={land.dnrInfo} />
      {land.corps && <AreaCorps corps={land.corps} />}
      <Group gap="xs" grow={false}>
        {directionsTo && (
          <Button
            component="a"
            href={directionsUrl(directionsTo)}
            target="_blank"
            rel="noreferrer"
            onClick={() => {
              countUse((names) => names.ACTIONS.directions);
            }}
            leftSection={<IconDirections size={18} />}
          >
            Directions
          </Button>
        )}
        <ButtonLink
          {...SEARCH_LINK}
          search={areaSearchLink(land.id, season ?? undefined)}
          variant="default"
          leftSection={<IconList size={18} />}
        >
          Hunts in the search
        </ButtonLink>
      </Group>
    </Stack>
  );
}

/** An id we don't know (or not an id at all): the header, and a way back to the search. */
function NotFoundPage(): JSX.Element {
  useDocumentTitle('Area not found');
  return (
    <BackShell
      title="Area not found"
      body={
        <EmptyState title="We don't know this area" action={<AnchorLink {...SEARCH_LINK}>Search hunts</AnchorLink>}>
          It may have been renamed or merged with another. Search for its hunts instead.
        </EmptyState>
      }
    />
  );
}
