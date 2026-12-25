import { seasonsPath } from '@ga-hunts/api/addresses';
import { GEORGIA_SEASON_ANIMALS } from '@ga-hunts/api/season-animals';
import { seasonsTitle } from '@ga-hunts/api/season-words';
import { Container, Group, Skeleton, Stack, Text, Title } from '@mantine/core';
import { useId, type JSX } from 'react';
import { useSeasonAreas, useSeasons } from '../api/queries';
import { isPausedWithoutData } from '../api/queryState';
import { areaPageLink, STATE, STATE_NAME } from '../app/addresses';
import { AnchorLink } from '../components/AnchorLink';
import { BackShell } from '../components/layout/BackShell';
import layout from '../components/layout/layout.module.css';
import { OfflineUnavailableState } from '../components/OfflineUnavailableState';
import { QueryErrorAlert } from '../components/QueryErrorAlert';
import { SeasonPills } from '../components/season/SeasonPills';
import { useWholeTitle } from '../hooks/useDocumentTitle';
import { seasonLabelShort } from '../search/format';
import { useCountPage } from '../stats/useCountPage';
import classes from './Seasons.module.css';

/** `/hunt/georgia/seasons`: the animals with a season page, then every area with a hunt this year, A to Z. */
export function SeasonsPage(): JSX.Element {
  const seasons = useSeasons();
  const latest = seasons.data?.at(-1) ?? null;
  const areas = useSeasonAreas();
  useWholeTitle(seasons.isPending ? null : seasonsTitle(STATE_NAME, latest));
  useCountPage(seasonsPath(STATE));
  const areasId = useId();
  const retry = (): void => {
    void areas.refetch();
  };

  return (
    <BackShell
      title="Seasons by animal"
      body={
        <Container size="md" py="md" px={{ base: 'sm', sm: 'md' }} className={layout.safeBottom}>
          <Stack gap="lg">
            <Stack gap="sm">
              <Title order={2} size="h3">
                {STATE_NAME} hunting seasons by animal{latest === null ? '' : ` ${seasonLabelShort(latest)}`}
              </Title>
              <Text>Each page has the statewide dates and the dates at every public area with that hunt.</Text>
              <SeasonPills label="Animals" animals={GEORGIA_SEASON_ANIMALS} />
            </Stack>
            <Stack gap="sm" component="section" aria-labelledby={areasId}>
              <Title order={2} size="h4" id={areasId}>
                Every area, A to Z
              </Title>
              {areas.data ? (
                <ul className={classes.areaList}>
                  {areas.data.areas.map(({ id, name }) => (
                    <li key={id}>
                      <AnchorLink {...areaPageLink(id, name)}>{name}</AnchorLink>
                    </li>
                  ))}
                </ul>
              ) : isPausedWithoutData(areas) ? (
                <OfflineUnavailableState onRetry={retry} />
              ) : areas.error ? (
                <QueryErrorAlert title="Could not load the areas" error={areas.error} onRetry={retry} />
              ) : (
                <Group>
                  <Skeleton height={400} radius="md" aria-busy />
                </Group>
              )}
            </Stack>
          </Stack>
        </Container>
      }
    />
  );
}
