import { Anchor, Group, Popover, Stack, Table, Text, Title, UnstyledButton } from '@mantine/core';
import { IconAcorn, IconInfoCircle } from '@tabler/icons-react';
import { Fragment, useId, type JSX } from 'react';
import type { HuntAcornsDto, LandMastDto, MastRating, MastRatings } from '../../api/client';
import {
  ACORNS_LABELS,
  acornsValue,
  MAST_COLUMN_LABELS,
  MAST_COLUMNS,
  MAST_RATING_COLORS,
  MAST_SOURCE_NOTE,
  NEARBY_ROUTE_NOTE,
  REGION_NOTE,
  routeName,
  surveyMonth,
} from '../../mast/mast';
import classes from '../nearby/nearby.module.css';

/** A rating's dot (beside its word, never alone). */
function RatingDot({ rating }: { readonly rating: MastRating }): JSX.Element {
  return <span className={classes.dot} style={{ background: MAST_RATING_COLORS[rating] }} aria-hidden />;
}

/** A rating with its dot, or a dash where DNR left the cell blank. */
function Rating({ rating }: { readonly rating: MastRating | null }): JSX.Element {
  if (!rating) {
    return (
      <Text span size="sm" c="dimmed" aria-label="Not rated">
        –
      </Text>
    );
  }
  return (
    <Group gap={4} wrap="nowrap" component="span">
      <RatingDot rating={rating} />
      <Text span size="sm">
        {rating}
      </Text>
    </Group>
  );
}

function PdfLink({ pdf }: { readonly pdf: string }): JSX.Element {
  return (
    <Anchor href={pdf} target="_blank" rel="noreferrer" size="xs" underline="always">
      DNR's survey (PDF)
    </Anchor>
  );
}

/** The card's popover: each route's total oak, the area's ecoregion's, and north Georgia's. */
function AcornsDetail({ acorns }: { readonly acorns: HuntAcornsDto }): JSX.Element {
  return (
    <Stack gap={6}>
      <Text size="sm" fw={600}>
        Acorn survey, {surveyMonth(acorns.surveyed_on)} (total oak)
      </Text>
      {acorns.routes.length === 0 && acorns.region && <Text size="xs">{REGION_NOTE}</Text>}
      {acorns.routes.map((r) => (
        <Group key={r.route} gap="xs" justify="space-between" wrap="nowrap">
          <Text size="sm">{routeName(r)}</Text>
          <Rating rating={r.total_oak} />
        </Group>
      ))}
      {acorns.region && (
        <Group gap="xs" justify="space-between" wrap="nowrap">
          <Text size="sm">{acorns.region.name}</Text>
          <Rating rating={acorns.region.total_oak} />
        </Group>
      )}
      <Group gap="xs" justify="space-between" wrap="nowrap">
        <Text size="sm" c="dimmed">
          North Georgia
        </Text>
        <Rating rating={acorns.north_georgia} />
      </Group>
      {acorns.routes.some((r) => r.relation === 'nearby') && (
        <Text size="xs" c="dimmed">
          {NEARBY_ROUTE_NOTE}
        </Text>
      )}
      <Text size="xs" c="dimmed">
        {MAST_SOURCE_NOTE}
      </Text>
      <PdfLink pdf={acorns.pdf} />
    </Stack>
  );
}

/**
 * A Bear hunt card's line: "Acorns this fall: ● Poor · ● Good  ⓘ Survey"; an area without a route reads
 * "Acorns in this region ● Good  ⓘ Region-wide".
 */
export function AcornsLine({ acorns }: { readonly acorns: HuntAcornsDto }): JSX.Element | null {
  const value = acornsValue(acorns);
  if (!value) return null;
  const button = value.scope === 'region' ? 'Region-wide' : 'Survey';
  return (
    <Group gap={4} wrap="nowrap" align="flex-start" role="group" aria-label={ACORNS_LABELS[value.scope]}>
      <IconAcorn size={15} aria-hidden style={{ flexShrink: 0, marginTop: 3 }} />
      <Group gap={6} wrap="wrap">
        <Text span size="sm" c="dimmed">
          {ACORNS_LABELS[value.scope]}
        </Text>
        {value.ratings.map((rating, i) => (
          <Fragment key={rating}>
            {i > 0 && (
              <Text span size="sm" c="dimmed" aria-hidden>
                ·
              </Text>
            )}
            <Group gap={4} wrap="nowrap" component="span">
              <RatingDot rating={rating} />
              <Text span size="sm" fw={500}>
                {rating}
              </Text>
            </Group>
          </Fragment>
        ))}
        <Popover position="bottom" shadow="md" withinPortal withArrow width={320}>
          <Popover.Target>
            <UnstyledButton className={classes.info} aria-label={`${button}: acorn survey details`}>
              <IconInfoCircle size={13} aria-hidden />
              <Text span size="xs">
                {button}
              </Text>
            </UnstyledButton>
          </Popover.Target>
          <Popover.Dropdown>
            <AcornsDetail acorns={acorns} />
          </Popover.Dropdown>
        </Popover>
      </Group>
    </Group>
  );
}

function RatingCells({ ratings }: { readonly ratings: MastRatings }): JSX.Element {
  return (
    <>
      {MAST_COLUMNS.map((c) => (
        <Table.Td key={c}>
          <Rating rating={ratings[c]} />
        </Table.Td>
      ))}
    </>
  );
}

/**
 * The area page's "Acorns this fall" panel (Seasons tab, every animal: deer and turkey use acorns
 * too): DNR's five ratings per route on or around the area, then the region-wide rows (the area's own
 * ecoregion first, marked), and last year's total oak on the same routes when DNR surveyed them. An area
 * without a route shows the region rows only, with a caption saying why.
 */
export function AreaAcorns({ mast }: { readonly mast: LandMastDto }): JSX.Element {
  const headingId = useId();
  const own = mast.region?.ecoregion;
  const ecoregions = [...mast.ecoregions].sort((a, b) => Number(b.ecoregion === own) - Number(a.ecoregion === own));
  return (
    <Stack gap={6} component="section" aria-labelledby={headingId}>
      <Title order={2} size="h5" id={headingId}>
        Acorns this fall
      </Title>
      <Text size="xs" c="dimmed">
        Georgia DNR survey, {surveyMonth(mast.surveyed_on)} · <PdfLink pdf={mast.pdf} />
      </Text>
      {mast.routes.length === 0 && <Text size="sm">{REGION_NOTE}</Text>}
      <Table.ScrollContainer type="native" tabIndex={0} minWidth={600}>
        <Table aria-labelledby={headingId} verticalSpacing={4}>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>{mast.routes.length > 0 ? 'Survey route' : 'Region'}</Table.Th>
              {MAST_COLUMNS.map((c) => (
                <Table.Th key={c}>{MAST_COLUMN_LABELS[c]}</Table.Th>
              ))}
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {mast.routes.map((r) => (
              <Table.Tr key={r.route}>
                <Table.Th scope="row" fw={500}>
                  {r.route}
                  {r.relation === 'nearby' && (
                    <Text size="xs" c="dimmed" title={NEARBY_ROUTE_NOTE}>
                      Nearby route
                    </Text>
                  )}
                </Table.Th>
                <RatingCells ratings={r.ratings} />
              </Table.Tr>
            ))}
            {ecoregions.map((e) => (
              <Table.Tr key={e.ecoregion}>
                <Table.Th scope="row" fw={e.ecoregion === own ? 500 : 400}>
                  {e.name}
                  <Text size="xs" c="dimmed">
                    {e.ecoregion === own ? "This area's region" : 'Region-wide'}
                  </Text>
                </Table.Th>
                <RatingCells ratings={e.ratings} />
              </Table.Tr>
            ))}
            <Table.Tr>
              <Table.Th scope="row" fw={400}>
                North Georgia
              </Table.Th>
              <RatingCells ratings={mast.north_georgia} />
            </Table.Tr>
          </Table.Tbody>
        </Table>
      </Table.ScrollContainer>
      {mast.previous && (
        <Text size="sm" c="dimmed">
          {mast.previous.season} survey, total oak:{' '}
          {mast.previous.routes.map((r) => `${r.route} ${r.ratings.total_oak ?? '–'}`).join(' · ')}
        </Text>
      )}
      {mast.routes.some((r) => r.relation === 'nearby') && (
        <Text size="xs" c="dimmed">
          Nearby route: {NEARBY_ROUTE_NOTE}
        </Text>
      )}
      <Text size="xs" c="dimmed">
        {MAST_SOURCE_NOTE}
      </Text>
    </Stack>
  );
}
