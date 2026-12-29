import { Button, Group, Skeleton, Stack, Text } from '@mantine/core';
import { useMemo, useState, type JSX } from 'react';
import type { AreaCardDto, HuntDto } from '../../api/client';
import { useHuntSearch } from '../../api/queries';
import { isPausedWithoutData } from '../../api/queryState';
import { lastSeasonLabel } from '../../harvest/labels';
import { useMarkLookup } from '../../marks/useMarks';
import { areaHuntsBody } from '../../search/areas';
import { dateRangeLabel, huntTitle } from '../../search/format';
import type { ApiSearchBody } from '../../search/request';
import { BookletButton } from '../booklet/BookletButton';
import { CorpsLine } from '../corps/CorpsProject';
import { FriendBubbles } from '../friends/FriendBubbles';
import { MarkButton } from '../marks/MarkButton';
import { OfflineUnavailableState } from '../OfflineUnavailableState';
import { QueryErrorAlert } from '../QueryErrorAlert';
import classes from './AreaHunts.module.css';
import { TagBadges } from './TagBadges';

/** Hunts shown at first, and more per "Show more". Few areas have more on one day. */
const HUNTS_SHOWN = 25;

/** An opened area card's hunts in the search's order, as slim rows like those under a calendar bar. */
export default function AreaHunts({
  area,
  body,
}: {
  readonly area: AreaCardDto;
  readonly body: ApiSearchBody;
}): JSX.Element {
  const [limit, setLimit] = useState(HUNTS_SHOWN);
  const huntsBody = useMemo(() => areaHuntsBody(body, area, limit), [body, area, limit]);
  const result = useHuntSearch(huntsBody);
  const { data } = result;
  const retry = (): void => {
    void result.refetch();
  };
  if (isPausedWithoutData(result)) return <OfflineUnavailableState onRetry={retry} />;
  if (result.error) return <QueryErrorAlert title="Could not load these hunts" error={result.error} onRetry={retry} />;
  if (!data) return <AreaHuntsLoading hunts={area.hunt_count} />;
  const left = data.total - data.hunts.length;
  return (
    <>
      <ul className={classes.rows}>
        {data.hunts.map((hunt) => (
          <HuntRow key={hunt.id} hunt={hunt} areaName={area.name} />
        ))}
      </ul>
      {left > 0 && (
        <Button
          variant="subtle"
          size="compact-sm"
          loading={result.isFetching}
          onClick={() => {
            setLimit((n) => n + HUNTS_SHOWN);
          }}
        >
          Show {Math.min(left, HUNTS_SHOWN)} more of {data.total}
        </Button>
      )}
    </>
  );
}

function AreaHuntsLoading({ hunts }: { readonly hunts: number }): JSX.Element {
  return <Skeleton height={44 * Math.min(hunts, 5)} radius="md" aria-busy />;
}

function HuntRow({ hunt, areaName }: { readonly hunt: HuntDto; readonly areaName: string }): JSX.Element {
  const marks = useMarkLookup();
  const last = lastSeasonLabel(hunt);
  // The booklet may list a part of the area under a name of its own.
  const part = hunt.location_name === areaName ? null : hunt.location_name;
  const needed = hunt.corps?.permit.needed;
  const permit = hunt.corps && (needed === 'yes' || needed === 'some') ? hunt.corps : null;
  return (
    <li className={classes.row}>
      <Stack gap={2} miw={0}>
        <Text size="sm">{huntTitle(hunt)}</Text>
        <Text size="xs" c="dimmed">
          {[
            dateRangeLabel(hunt.start_date, hunt.end_date) ?? 'Dates not published',
            part,
            last && `${last} last season`,
          ]
            .filter(Boolean)
            .join(' · ')}
        </Text>
        <TagBadges tags={hunt.specifications} />
        {permit && <CorpsLine corps={permit} />}
        {/* The listing, and "Report a problem" under it, as on a hunt's own card. */}
        <BookletButton hunt={hunt} variant="link" />
      </Stack>
      {marks.canMark && (
        <Group gap="xs" wrap="nowrap" className={classes.actions}>
          <FriendBubbles hunt={hunt} />
          <MarkButton hunt={hunt} mark={marks.markOf(hunt.id)} />
        </Group>
      )}
    </li>
  );
}
