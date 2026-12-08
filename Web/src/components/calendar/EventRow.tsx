import { Badge, Group, Stack, Text } from '@mantine/core';
import type { JSX } from 'react';
import type { CalendarEventDto } from '../../api/client';
import { EVENT_TAGS, eventPlace, eventSearch, eventTitle } from '../../calendar/events';
import type { SearchState } from '../../search/schema';
import { withPatch } from '../../search/url';
import { AnchorLink } from '../AnchorLink';
import classes from './Calendar.module.css';

/** Tag colours; the tag's text carries the meaning too (colour is never the only signal). */
const TAG_COLORS = { open: 'green', close: 'orange' } as const;

export interface EventRowProps {
  readonly event: CalendarEventDto;
  /** The current search: the row links to it in the List view, narrowed to this event. */
  readonly search: SearchState;
  /** Month grid cells: one line, place in the tooltip text. */
  readonly compact?: boolean;
}

/**
 * OPENS / CLOSES, "Deer · Archery" (or a picked group, "Small game · Small Game Weapons", with its
 * animals), and where; links to those hunts in the List view.
 */
export function EventRow({ event, search, compact = false }: EventRowProps): JSX.Element {
  const tag = (
    <Badge size="xs" variant="light" color={TAG_COLORS[event.kind]} className={classes.tag}>
      {EVENT_TAGS[event.kind]}
    </Badge>
  );
  const title = eventTitle(event);
  // A picked group's hunts come as one row ("Small game"): say which animals, then where.
  const place = event.group === null ? eventPlace(event) : `${event.animals.join(', ')} · ${eventPlace(event)}`;
  return (
    <AnchorLink
      to="/"
      search={withPatch<SearchState>(search, eventSearch(event))}
      underline="never"
      c="inherit"
      className={compact ? classes.compactRow : classes.row}
      title={compact ? `${EVENT_TAGS[event.kind]}: ${title}, ${place}` : undefined}
    >
      {compact ? (
        <Group gap={4} wrap="nowrap">
          {tag}
          <Text size="xs" truncate>
            {title}
          </Text>
        </Group>
      ) : (
        <Group gap="sm" wrap="nowrap" align="flex-start">
          {tag}
          <Stack gap={0} style={{ minWidth: 0 }}>
            <Text size="sm" fw={600}>
              {title}
            </Text>
            <Text size="sm" c="dimmed">
              {place}
            </Text>
          </Stack>
        </Group>
      )}
    </AnchorLink>
  );
}
