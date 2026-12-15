import { Anchor, Badge, Popover, Stack, Text, UnstyledButton } from '@mantine/core';
import { IconSparkles } from '@tabler/icons-react';
import type { JSX } from 'react';
import type { LandChangeDto, LandChangeRowDto } from '../../api/client';
import { landChangeAccessibleName, landChangeSentence } from '../../lands/changes';

/** What changed, staff's note and DNR's link: the badge's popover and the area page's line. */
export function LandChangeDetail({ change }: { change: LandChangeRowDto }): JSX.Element {
  return (
    <Stack gap={4}>
      <Text size="sm">{landChangeSentence(change)}</Text>
      {change.note && <Text size="sm">{change.note}</Text>}
      {change.source_url && (
        <Anchor href={change.source_url} target="_blank" rel="noopener noreferrer" size="sm">
          More from DNR ↗
        </Anchor>
      )}
    </Stack>
  );
}

/**
 * "New", "Expanded", "New last season" or "Expanded last season" beside a hunt's location, with a
 * sparkle. An ink outline, clear of the location-type, Specialty, rut and CWD colours, always with
 * its word. Tapping or clicking it says what changed.
 */
export function LandChangeBadge({ change }: { change: LandChangeDto | null }): JSX.Element | null {
  if (!change) return null;
  return (
    <Popover position="bottom" shadow="md" withinPortal withArrow>
      <Popover.Target>
        <UnstyledButton aria-label={landChangeAccessibleName(change)} style={{ flexShrink: 0 }}>
          <Badge
            component="span"
            size="sm"
            color="dark"
            variant="outline"
            leftSection={<IconSparkles size={12} aria-hidden />}
            style={{ cursor: 'pointer' }}
          >
            {change.label}
          </Badge>
        </UnstyledButton>
      </Popover.Target>
      <Popover.Dropdown maw={300}>
        <LandChangeDetail change={change} />
      </Popover.Dropdown>
    </Popover>
  );
}
