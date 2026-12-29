import { seasonPath } from '@ga-hunts/api/addresses';
import { GEORGIA_SEASON_ANIMALS } from '@ga-hunts/api/season-animals';
import { endedText, seasonHeading, seasonName, seasonTitle } from '@ga-hunts/api/season-words';
import { Anchor, Container, Group, Paper, Skeleton, Stack, Text, Title } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconCurrentLocation, IconExternalLink, IconMap2 } from '@tabler/icons-react';
import { getRouteApi } from '@tanstack/react-router';
import type { JSX } from 'react';
import type { SeasonPageDto } from '../api/client';
import { useAllFilterOptions, useSeasonPage, useSeasons } from '../api/queries';
import { isPausedWithoutData } from '../api/queryState';
import { SEARCH_LINK, SEASONS_LINK, STATE, STATE_NAME } from '../app/addresses';
import { AnchorLink } from '../components/AnchorLink';
import { ButtonLink } from '../components/ButtonLink';
import { EmptyState } from '../components/EmptyState';
import { BackShell } from '../components/layout/BackShell';
import layout from '../components/layout/layout.module.css';
import { SeasonSelect } from '../components/layout/SeasonSelect';
import { OfflineUnavailableState } from '../components/OfflineUnavailableState';
import { QueryErrorAlert } from '../components/QueryErrorAlert';
import { SeasonAreas } from '../components/season/SeasonAreas';
import { SeasonPills } from '../components/season/SeasonPills';
import { StatewideDates, ZoneDates } from '../components/season/StatewideDates';
import { useWholeTitle } from '../hooks/useDocumentTitle';
import { useGeolocation } from '../hooks/useGeolocation';
import { RUT_MAP_CHOICE } from '../map/rut';
import { seasonLabelShort } from '../search/format';
import type { SearchState } from '../search/schema';
import { useSeasonPhase } from '../search/useSeasonPhase';
import { openCountyMapWith } from '../state/countyMap';
import { useCountPage } from '../stats/useCountPage';

const route = getRouteApi('/hunt/$state/seasons/$animal');

type SeasonAnimal = (typeof GEORGIA_SEASON_ANIMALS)[number];

/** `/hunt/georgia/seasons/turkey`: when the season is, statewide or by zone, and at every public area. */
export function SeasonPage(): JSX.Element {
  const key = route.useParams().animal.toLowerCase();
  const animal = GEORGIA_SEASON_ANIMALS.find((a) => a.key === key);
  if (animal) return <AnimalSeason key={key} animal={animal} />;
  return (
    <BackShell
      title="Season not found"
      share={false}
      body={
        <Container size="sm" py="xl">
          <EmptyState
            title="We have no season page for that animal"
            action={<AnchorLink {...SEASONS_LINK}>Seasons by animal</AnchorLink>}
          >
            The search has every animal in the booklet.
          </EmptyState>
        </Container>
      }
    />
  );
}

function AnimalSeason({ animal }: { readonly animal: SeasonAnimal }): JSX.Element {
  const search = route.useSearch();
  const navigate = route.useNavigate();
  const result = useSeasonPage(animal.key, search.season);
  const seasons = useSeasons();
  const latest = seasons.data?.at(-1) ?? null;
  const page = result.data?.page ?? null;
  useWholeTitle(page ? seasonTitle(STATE_NAME, animal.word, page.season) : null);
  useCountPage(seasonPath(STATE, animal.key));
  const retry = (): void => {
    void result.refetch();
  };

  return (
    <BackShell
      title={seasonName(animal.word)}
      actions={
        <SeasonSelect
          seasons={seasons.data ?? []}
          season={page?.season ?? null}
          label="Hunt year"
          onChange={(next) => {
            void navigate({ search: { season: next === latest ? undefined : next }, replace: true });
          }}
        />
      }
      body={
        <Container size="md" py="md" px={{ base: 'sm', sm: 'md' }} className={layout.safeBottom}>
          {page ? (
            <Content animal={animal} page={page} latest={latest} />
          ) : isPausedWithoutData(result) ? (
            <OfflineUnavailableState onRetry={retry} />
          ) : result.error ? (
            <QueryErrorAlert title="Could not load this season" error={result.error} onRetry={retry} />
          ) : result.isPending ? (
            <Skeleton height={500} radius="md" aria-busy />
          ) : (
            <EmptyState title="No dates yet">No booklet has been imported.</EmptyState>
          )}
        </Container>
      }
    />
  );
}

/** "Hunts near me" has opened the search by the time the phone answers, so a message of this page's would never show. */
const sayNoLocation = (message: string): void => {
  notifications.show({ color: 'yellow', title: 'Hunts aren’t sorted by distance', message });
};

function Content({
  animal,
  page,
  latest,
}: {
  readonly animal: SeasonAnimal;
  readonly page: SeasonPageDto;
  readonly latest: number | null;
}): JSX.Element {
  const phase = useSeasonPhase();
  const options = useAllFilterOptions().data;
  const { locate } = useGeolocation(sayNoLocation);
  const older = latest !== null && page.season < latest;
  const ended = !older && phase === 'ended';
  const year = seasonLabelShort(page.season);
  // The latest hunt year is the search's own.
  const hunts: SearchState = {
    animal: [...animal.animals],
    when: 'any',
    ...(older ? { season: page.season } : {}),
  };

  return (
    <Stack gap="lg">
      <Stack gap="sm">
        <Text size="sm" c="dimmed" component="nav" aria-label="Breadcrumb">
          <AnchorLink {...SEARCH_LINK} size="sm">
            Hunts
          </AnchorLink>{' '}
          ›{' '}
          <AnchorLink {...SEASONS_LINK} size="sm">
            Seasons
          </AnchorLink>{' '}
          › {animal.label}
        </Text>
        <Title order={2} size="h3">
          {STATE_NAME} {animal.word} season {year}
        </Title>
        {ended && options?.latestDates && (
          <Paper withBorder radius="md" px="sm" py="xs" role="note">
            <Text size="sm" fw={600}>
              {seasonHeading('ended', page.season)}
            </Text>
            <Text size="sm">{endedText(STATE_NAME, options.latestDates, options.regulations)}</Text>
          </Paper>
        )}
        <Text>
          {page.summary[ended || older ? 'ended' : 'current'].map((part, i) =>
            part.strong ? <b key={i}>{part.text}</b> : part.text,
          )}
        </Text>
        <Group gap="xs">
          <ButtonLink {...SEARCH_LINK} search={{ ...hunts, view: 'map' }} leftSection={<IconMap2 size={16} />}>
            See {animal.word} hunts on the map
          </ButtonLink>
          <ButtonLink
            {...SEARCH_LINK}
            search={{ ...hunts, view: 'list', sort: ['distance', 'start_date'] }}
            variant="default"
            leftSection={<IconCurrentLocation size={16} />}
            onClick={locate}
          >
            Hunts near me
          </ButtonLink>
          {animal.key === 'deer' && (
            <ButtonLink
              {...SEARCH_LINK}
              search={{ ...hunts, scope: 'statewide', view: 'map' }}
              variant="default"
              onClick={() => {
                openCountyMapWith(RUT_MAP_CHOICE);
              }}
            >
              Rut dates by county
            </ButtonLink>
          )}
        </Group>
      </Stack>
      {page.zones && <ZoneDates zones={page.zones} search={{ ...hunts, scope: 'statewide' }} />}
      {page.statewide.length > 0 && (
        <StatewideDates
          title={page.zones ? 'Other statewide dates' : 'Statewide dates'}
          lines={page.statewide}
          search={{ ...hunts, scope: 'statewide' }}
        />
      )}
      <SeasonAreas animal={animal} areas={page.areas} season={older ? page.season : undefined} />
      <Stack gap="sm" component="section" aria-label="Other seasons">
        <Title order={3} size="h4">
          Other seasons
        </Title>
        <SeasonPills label="Other seasons" animals={GEORGIA_SEASON_ANIMALS.filter((a) => a.key !== animal.key)} />
      </Stack>
      <Text size="sm" c="dimmed">
        Dates are from the {year} {STATE_NAME} DNR booklet. The booklet is the authority: check it before you go.{' '}
        {options && (
          <Anchor href={options.regulations.url} target="_blank" rel="noopener noreferrer" size="sm" underline="always">
            Open the booklet at DNR <IconExternalLink size={14} aria-hidden style={{ verticalAlign: -2 }} />
          </Anchor>
        )}
      </Text>
    </Stack>
  );
}
