import {
  ActionIcon,
  Alert,
  AppShell,
  Badge,
  Box,
  Button,
  Center,
  Container,
  Group,
  Loader,
  ScrollArea,
  Select,
  Skeleton,
  Stack,
  Tabs,
  Text,
  Title,
} from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { IconAlertTriangle, IconArrowLeft, IconDirections, IconList } from '@tabler/icons-react';
import { getRouteApi, useCanGoBack, useRouter } from '@tanstack/react-router';
import { lazy, Suspense, useMemo, type JSX } from 'react';
import { ApiError, type PublicLandDto } from '../api/client';
import { useAreaHarvest, useHarvestStats, useHuntSearch, usePublicLand, useSeasons } from '../api/queries';
import { AREA_TAB_LABELS, AREA_TABS, parseLandId, type AreaSearch } from '../area/schema';
import { areaHuntsBody, areaSearchLink, bookletPages, bookletPagesLabel, directionsUrl } from '../area/seasons';
import { AnchorLink } from '../components/AnchorLink';
import { AreaHarvest } from '../components/area/AreaHarvest';
import { AreaNotes } from '../components/area/AreaNotes';
import { AreaSeasons } from '../components/area/AreaSeasons';
import { SeasonTimeline } from '../components/area/SeasonTimeline';
import { ButtonLink } from '../components/ButtonLink';
import { AccountMenu } from '../components/layout/AccountMenu';
import { SettingsMenu } from '../components/layout/SettingsMenu';
import { colorFor } from '../map/layers';
import { countLabel, seasonLabel, seasonLabelShort } from '../search/format';
import { todayIso } from '../search/when';
import classes from './AreaPage.module.css';

// MapLibre is large: load it only here, and only once the land is known.
const AreaMap = lazy(() => import('../components/area/AreaMap'));

const route = getRouteApi('/area/$publicLandId');
const HEADER_HEIGHT = 60;

/** "Jasper County" / "Jasper and Jones counties" / "Jasper, Jones and Putnam counties". */
function countiesLabel(counties: readonly string[]): string | null {
  if (counties.length === 0) return null;
  if (counties.length === 1) return `${counties[0] ?? ''} County`;
  return `${counties.slice(0, -1).join(', ')} and ${counties.at(-1) ?? ''} counties`;
}

/**
 * One public land: its map, this hunt year's seasons on a timeline and as a list, DNR's harvest
 * figures season by season, and the booklet's notes. Reached from hunt cards and the table, the
 * map popup, and harvest results.
 */
export function AreaPage(): JSX.Element {
  const { publicLandId } = route.useParams();
  const id = parseLandId(publicLandId);
  return id === null ? <AreaShell title="Area not found" body={<NotFound />} /> : <AreaView id={id} />;
}

function AreaView({ id }: { readonly id: number }): JSX.Element {
  const search = route.useSearch();
  const navigate = route.useNavigate();
  const isDesktop = useMediaQuery('(min-width: 75em)', false, { getInitialValueInEffect: false });
  const isTablet = useMediaQuery('(min-width: 48em)', false, { getInitialValueInEffect: false });
  const tab = search.tab ?? 'seasons';

  const land = usePublicLand(id);
  const seasons = useSeasons();
  const huntYears = seasons.data ?? [];
  const latest = huntYears.at(-1) ?? null;
  // A year we have no booklet for (an old or edited link) falls back to the latest, as the search page does.
  const season = search.season !== undefined && huntYears.includes(search.season) ? search.season : latest;
  const body = useMemo(() => (season === null ? null : areaHuntsBody(id, season)), [id, season]);
  const hunts = useHuntSearch(body);
  // While another year loads, the query keeps the previous year's hunts: never show them under the new year.
  const huntData = hunts.isPlaceholderData ? undefined : hunts.data;
  // Harvest only loads when its tab is open: every season DNR published, then this land's rows.
  const harvestSeasons = useHarvestStats(undefined, tab === 'harvest');
  const harvest = useAreaHarvest(id, tab === 'harvest' ? harvestSeasons.data?.seasons : undefined);
  const today = todayIso();
  const update = (patch: Partial<AreaSearch>): void => {
    void navigate({ search: (prev) => ({ ...prev, ...patch }), replace: true });
  };

  if (land.error) {
    const missing = land.error instanceof ApiError && land.error.status === 404;
    return (
      <AreaShell
        title={missing ? 'Area not found' : 'Area'}
        body={
          missing ? (
            <NotFound />
          ) : (
            <Container size="sm" py="xl">
              <Alert color="red" icon={<IconAlertTriangle size={18} />} title="Could not load this area">
                {land.error.message}
              </Alert>
            </Container>
          )
        }
      />
    );
  }

  const huntList = huntData?.hunts ?? [];
  const yearPicker = (
    <Select
      aria-label="Hunt year"
      size="sm"
      w={{ base: 104, sm: 130 }}
      data={[...huntYears].reverse().map((s) => ({ value: String(s), label: seasonLabelShort(s) }))}
      value={season === null ? null : String(season)}
      allowDeselect={false}
      onChange={(value) => {
        if (value) update({ season: Number(value) === latest ? undefined : Number(value) });
      }}
      comboboxProps={{ shadow: 'md' }}
    />
  );

  const map = land.data ? (
    <Suspense
      fallback={
        <Center h="100%">
          <Loader aria-label="Loading map" />
        </Center>
      }
    >
      <AreaMap land={land.data} />
    </Suspense>
  ) : (
    <Skeleton h="100%" radius={0} />
  );

  const content = (
    <Stack gap="md" p={{ base: 'sm', sm: 'md' }} className={classes.safeBottom}>
      {land.data ? (
        <Summary land={land.data} season={season} huntCount={huntData?.total} pages={huntList} />
      ) : (
        <Skeleton h={90} />
      )}
      {isTablet && season !== null && huntData && <SeasonTimeline season={season} hunts={huntList} today={today} />}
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
          {hunts.error ? (
            <Alert color="red" icon={<IconAlertTriangle size={18} />} title="Could not load the seasons">
              {hunts.error.message}
            </Alert>
          ) : !huntData || !land.data || season === null ? (
            <Skeleton h={160} />
          ) : (
            <AreaSeasons landId={id} landName={land.data.name} season={season} hunts={huntList} today={today} />
          )}
        </Tabs.Panel>
        <Tabs.Panel value="harvest" pt="md">
          {harvest.error ? (
            <Alert color="red" icon={<IconAlertTriangle size={18} />} title="Could not load the harvest figures">
              {harvest.error.message}
            </Alert>
          ) : (
            <AreaHarvest
              landId={id}
              stats={harvest.data?.stats ?? []}
              seasons={harvestSeasons.data?.seasons ?? []}
              loading={
                harvestSeasons.isLoading || (harvest.isLoading && (harvestSeasons.data?.seasons.length ?? 0) > 0)
              }
              animal={search.animal}
              onAnimalChange={(animal) => {
                update({ animal: animal === 'Deer' ? undefined : animal });
              }}
            />
          )}
        </Tabs.Panel>
        <Tabs.Panel value="notes" pt="md">
          {huntData ? <AreaNotes hunts={huntList} /> : <Skeleton h={120} />}
        </Tabs.Panel>
      </Tabs>
    </Stack>
  );

  return (
    <AreaShell
      title={land.data?.name ?? ''}
      yearPicker={yearPicker}
      body={
        isDesktop ? (
          <Box className={classes.split}>
            <Box className={classes.splitMap}>{map}</Box>
            <ScrollArea className={classes.splitContent} type="auto">
              {content}
            </ScrollArea>
          </Box>
        ) : (
          <>
            <Box className={classes.stackedMap}>{map}</Box>
            {content}
          </>
        )
      }
    />
  );
}

/** Type badge, counties, how many seasons and booklet pages; Directions and the search. */
function Summary({
  land,
  season,
  huntCount,
  pages,
}: {
  readonly land: PublicLandDto;
  readonly season: number | null;
  readonly huntCount: number | undefined;
  readonly pages: readonly { source_page: number }[];
}): JSX.Element {
  const counties = countiesLabel(land.counties);
  const booklet = bookletPagesLabel(bookletPages(pages));
  return (
    <Stack gap="xs">
      <Group gap="xs" wrap="wrap">
        {land.locationType && (
          <Badge color={colorFor(land.locationType)} variant="light">
            {land.locationType}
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
      <Group gap="xs" grow={false}>
        {land.point && (
          <Button
            component="a"
            href={directionsUrl(land.point)}
            target="_blank"
            rel="noreferrer"
            leftSection={<IconDirections size={18} />}
          >
            Directions
          </Button>
        )}
        <ButtonLink
          to="/"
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

/** Header: back, the area's name, hunt year, account and ⋮ menus. */
function AreaShell({
  title,
  yearPicker,
  body,
}: {
  readonly title: string;
  readonly yearPicker?: JSX.Element;
  readonly body: JSX.Element;
}): JSX.Element {
  const router = useRouter();
  const canGoBack = useCanGoBack();
  return (
    <AppShell header={{ height: HEADER_HEIGHT }} padding={0}>
      <AppShell.Header>
        <Group h="100%" px="sm" gap="xs" justify="space-between" wrap="nowrap">
          <Group gap="xs" wrap="nowrap" style={{ minWidth: 0 }}>
            <ActionIcon
              variant="subtle"
              color="gray"
              size={44}
              aria-label="Back"
              onClick={() => {
                // Back to the search, harvest results or map that led here; else to the search.
                if (canGoBack) router.history.back();
                else void router.navigate({ to: '/' });
              }}
            >
              <IconArrowLeft size={22} />
            </ActionIcon>
            <Title order={1} size="h4" lineClamp={1}>
              {title}
            </Title>
          </Group>
          <Group gap="xs" wrap="nowrap">
            {yearPicker}
            <AccountMenu />
            <SettingsMenu />
          </Group>
        </Group>
      </AppShell.Header>
      <AppShell.Main>{body}</AppShell.Main>
    </AppShell>
  );
}

function NotFound(): JSX.Element {
  return (
    <Center py="xl">
      <Stack align="center" gap="xs" maw={360} ta="center">
        <Text fw={600}>We don&apos;t know this area</Text>
        <Text size="sm" c="dimmed">
          It may have been renamed or merged with another. Search for its hunts instead.
        </Text>
        <AnchorLink to="/">Search hunts</AnchorLink>
      </Stack>
    </Center>
  );
}
