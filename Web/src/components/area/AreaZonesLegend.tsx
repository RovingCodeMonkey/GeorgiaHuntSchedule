import { Box, Group, Stack, Text } from '@mantine/core';
import { useId, type JSX } from 'react';
import type { LandAreaDto } from '../../api/client';
import { AREAS_NOTE, areaLegend } from '../../area/areas';

/**
 * The legend for DNR's designated areas drawn on the area map: a swatch and heading per kind, with
 * DNR's own designations under it, and the note that the booklet's rules apply. Nothing without areas.
 */
export function AreaZonesLegend({ areas }: { readonly areas: readonly LandAreaDto[] }): JSX.Element | null {
  const titleId = useId();
  const entries = areaLegend(areas);
  if (entries.length === 0) return null;
  return (
    <Stack gap={4} component="section" aria-labelledby={titleId}>
      <Text id={titleId} size="xs" fw={600}>
        Marked areas on the map
      </Text>
      <Group gap="md" wrap="wrap" align="flex-start">
        {entries.map((e) => (
          <Group key={e.kind} gap={6} wrap="nowrap" align="flex-start">
            <Box
              aria-hidden
              mt={3}
              w={12}
              h={12}
              style={{
                flex: 'none',
                background: e.color,
                opacity: 0.7,
                border: `1px dashed ${e.color}`,
                borderRadius: 2,
              }}
            />
            <Text size="xs">
              <Text span size="xs" fw={500}>
                {e.label}
              </Text>
              {e.designations.some((d) => d !== e.label) && (
                <Text span size="xs" c="dimmed">
                  {`: ${e.designations.join(', ')}`}
                </Text>
              )}
            </Text>
          </Group>
        ))}
      </Group>
      <Text size="xs" c="dimmed">
        {AREAS_NOTE}
      </Text>
    </Stack>
  );
}
