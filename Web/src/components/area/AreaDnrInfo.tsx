import { Anchor, Badge, Group, Text } from '@mantine/core';
import { IconExternalLink, IconSpeedboat, IconTent, IconWheelchair } from '@tabler/icons-react';
import { useId, type JSX } from 'react';
import type { DnrInfo } from '../../api/client';
import { AMENITY_LABELS, amenitiesOf, showsDnrInfo, type Amenity } from '../../area/dnr';

const ICONS: Readonly<Record<Amenity, typeof IconTent>> = {
  camping: IconTent,
  ada: IconWheelchair,
  boat_ramp: IconSpeedboat,
};

/** An external DNR link (new tab), marked as leaving the site. */
function DnrLink({ href, children }: { readonly href: string; readonly children: string }): JSX.Element {
  return (
    <Anchor href={href} target="_blank" rel="noreferrer" size="sm" inline>
      <Group component="span" gap={4} wrap="nowrap" display="inline-flex">
        {children}
        <IconExternalLink size={14} aria-hidden />
      </Group>
    </Anchor>
  );
}

/**
 * What Georgia DNR lists for the property: its facilities (camping, ADA access, boat ramp) and links
 * to its DNR page and nearby lodging. Nothing when DNR doesn't list the area.
 */
export function AreaDnrInfo({ info }: { readonly info: DnrInfo | null }): JSX.Element | null {
  const labelId = useId();
  if (!showsDnrInfo(info)) return null;
  const amenities = amenitiesOf(info);
  return (
    <Group gap="xs" wrap="wrap" role="group" aria-labelledby={labelId}>
      <Text id={labelId} size="sm" c="dimmed">
        Georgia DNR lists:
      </Text>
      {amenities.map((a) => {
        const Icon = ICONS[a];
        return (
          <Badge key={a} variant="outline" color="gray" tt="none" fw={500} leftSection={<Icon size={14} aria-hidden />}>
            {AMENITY_LABELS[a]}
          </Badge>
        );
      })}
      {info.dnr_url && <DnrLink href={info.dnr_url}>DNR page</DnrLink>}
      {info.lodging_url && <DnrLink href={info.lodging_url}>Nearby lodging</DnrLink>}
    </Group>
  );
}
