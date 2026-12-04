import { SegmentedControl } from '@mantine/core';
import type { JSX } from 'react';
import { BASEMAP_LABELS, BASEMAPS } from '../../map/basemaps';
import { useUiStore } from '../../state/ui';

/** Streets / Topo / Satellite: the base map every map shares (remembered on this device). */
export function BasemapSwitch(): JSX.Element {
  const basemap = useUiStore((s) => s.basemap);
  const setBasemap = useUiStore((s) => s.setBasemap);
  return (
    <SegmentedControl
      size="xs"
      value={basemap}
      onChange={(value) => {
        const next = BASEMAPS.find((b) => b === value);
        if (next) setBasemap(next);
      }}
      data={BASEMAPS.map((key) => ({ value: key, label: BASEMAP_LABELS[key] }))}
      aria-label="Base map"
    />
  );
}
