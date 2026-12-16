import { SegmentedControl } from '@mantine/core';
import type { JSX } from 'react';
import { BASEMAP_LABELS, BASEMAPS } from '../../map/basemaps';
import { useUiStore, type Basemap } from '../../state/ui';

/** Streets / Topo / Satellite: the base map every map shares (remembered on this device). */
export function BasemapSwitch({
  value,
  onSelect,
}: {
  readonly value?: Basemap | undefined;
  readonly onSelect?: ((basemap: Basemap) => void) | undefined;
} = {}): JSX.Element {
  const stored = useUiStore((s) => s.basemap);
  const setBasemap = useUiStore((s) => s.setBasemap);
  return (
    <SegmentedControl
      size="xs"
      value={value ?? stored}
      onChange={(nextValue) => {
        const next = BASEMAPS.find((b) => b === nextValue);
        if (!next) return;
        onSelect?.(next);
        setBasemap(next);
      }}
      data={BASEMAPS.map((key) => ({ value: key, label: BASEMAP_LABELS[key] }))}
      aria-label="Base map"
    />
  );
}
