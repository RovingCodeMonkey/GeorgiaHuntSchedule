import { Anchor, Badge, Card, Collapse, Group, Stack, Text } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { IconCalendarEvent, IconChartBar, IconMapPin, IconTarget } from '@tabler/icons-react';
import type { JSX } from 'react';
import type { HuntDto } from '../../api/client';
import { dateRangeLabel, huntTitle, milesLabel } from '../../search/format';
import { colorFor } from '../../map/layers';
import { useMarkLookup } from '../../marks/useMarks';
import { FriendBubbles } from '../friends/FriendBubbles';
import { MarkButton } from '../marks/MarkButton';
import { AnchorLink } from '../AnchorLink';
import { averageHint, historyLine } from './harvest';

/**
 * One hunt, compact; tap "Details" for counties, notes and the booklet source.
 * `areaLink` (default on) links to the hunt's area page; the area page itself turns it off.
 * Signed in, the user's mark (Interested, Going) shows at the bottom right and changes from there.
 */
export function HuntCard({
  hunt,
  areaLink = true,
}: {
  readonly hunt: HuntDto;
  readonly areaLink?: boolean;
}): JSX.Element {
  const [opened, { toggle }] = useDisclosure(false);
  const dates = dateRangeLabel(hunt.start_date, hunt.end_date);
  const distance = milesLabel(hunt.distance_miles);
  const history = historyLine(hunt);
  const marks = useMarkLookup();

  return (
    <Card withBorder padding="sm" radius="md">
      <Stack gap={6}>
        <Group justify="space-between" align="flex-start" wrap="nowrap" gap="xs">
          <Text fw={600} size="sm" lh={1.3}>
            {hunt.location_name}
          </Text>
          <Badge size="sm" color={colorFor(hunt.location_type)} variant="light" style={{ flexShrink: 0 }}>
            {hunt.location_type}
          </Badge>
        </Group>
        <Group gap="xs">
          <Group gap={4}>
            <IconTarget size={15} aria-hidden />
            <Text size="sm">{huntTitle(hunt)}</Text>
          </Group>
          {distance && (
            <Group gap={4}>
              <IconMapPin size={15} aria-hidden />
              <Text size="sm" c="dimmed">
                {distance}
              </Text>
            </Group>
          )}
        </Group>
        <Group gap={4}>
          <IconCalendarEvent size={15} aria-hidden />
          <Text size="sm" c={dates ? undefined : 'dimmed'} fs={dates ? undefined : 'italic'}>
            {dates ?? 'Dates not published'}
          </Text>
        </Group>
        {history && (
          <Group gap={4} wrap="nowrap" align="flex-start" title={averageHint(hunt) ?? undefined}>
            <IconChartBar size={15} aria-hidden style={{ flexShrink: 0, marginTop: 2 }} />
            <Text size="sm" c="dimmed">
              {history}
            </Text>
          </Group>
        )}
        {hunt.specifications.length > 0 && (
          <Group gap={4}>
            {hunt.specifications.map((s) => (
              <Badge key={s} size="xs" variant="outline" color="gray">
                {s}
              </Badge>
            ))}
          </Group>
        )}
        <Group gap="md" wrap="nowrap">
          <Anchor component="button" type="button" size="xs" onClick={toggle} aria-expanded={opened} ta="left">
            {opened ? 'Hide details' : 'Details'}
          </Anchor>
          {areaLink && hunt.public_land_id !== null && (
            <AnchorLink
              to="/area/$publicLandId"
              params={{ publicLandId: String(hunt.public_land_id) }}
              search={{ season: hunt.season_start_year }}
              size="xs"
            >
              Area page
            </AnchorLink>
          )}
          {marks.canMark && (
            <Group ml="auto" gap="xs" wrap="nowrap">
              <FriendBubbles hunt={hunt} />
              <MarkButton hunt={hunt} mark={marks.markOf(hunt.id)} />
            </Group>
          )}
        </Group>
        <Collapse expanded={opened}>
          <Stack gap={4}>
            {hunt.counties.length > 0 && <Detail label="Counties" value={hunt.counties.join(', ')} />}
            {hunt.specifications_text && <Detail label="Specifications" value={hunt.specifications_text} />}
            {hunt.bag_limit_notes && <Detail label="Notes" value={hunt.bag_limit_notes} />}
            <Detail label={`Booklet (PDF page ${String(hunt.source_page)})`} value={hunt.source_text} />
          </Stack>
        </Collapse>
      </Stack>
    </Card>
  );
}

function Detail({ label, value }: { readonly label: string; readonly value: string }): JSX.Element {
  return (
    <Text size="xs">
      <Text span fw={600} size="xs">
        {label}:{' '}
      </Text>
      {value}
    </Text>
  );
}
