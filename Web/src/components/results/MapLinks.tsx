import { Button, Group } from '@mantine/core';
import { IconDirections, IconMap } from '@tabler/icons-react';
import type { JSX } from 'react';
import { googleMapsUrl, onxUrl, type LandMapTarget } from '../../map/quicklinks';
import { countUse } from '../../stats/count';

/**
 * A hunt card's links to outside map apps, in its bottom button row: driving directions in Google
 * Maps and the land in the onX Hunt web map. Both open in a new tab; nothing renders without a target
 * (statewide, zone and county rows, or a land without a point). A click on either is a link click, so
 * the card's own "Show on map" doesn't also run (`isPlainCardClick`).
 */
export function MapLinks({ target }: { readonly target: LandMapTarget | null }): JSX.Element | null {
  if (!target) return null;
  return (
    // Together: where the row is full, both go to the next one.
    <Group gap={4} wrap="nowrap">
      <Button
        component="a"
        href={googleMapsUrl(target)}
        target="_blank"
        rel="noreferrer"
        variant="subtle"
        size="compact-sm"
        leftSection={<IconDirections size={16} aria-hidden />}
        aria-label="Directions in Google Maps"
        onClick={() => {
          countUse((names) => names.ACTIONS.directions);
        }}
      >
        Directions
      </Button>
      <Button
        component="a"
        href={onxUrl(target)}
        target="_blank"
        rel="noreferrer"
        variant="subtle"
        size="compact-sm"
        leftSection={<IconMap size={16} aria-hidden />}
        aria-label="Open in onX Hunt"
      >
        onX
      </Button>
    </Group>
  );
}
