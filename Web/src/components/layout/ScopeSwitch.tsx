import { SegmentedControl } from '@mantine/core';
import type { JSX } from 'react';
import type { SearchScope } from '../../api/client';
import { SCOPE_LABELS, SCOPES } from '../../search/schema';

/** What the switch shows: one of the search's two sides, or the harvest results page. */
export type ScopeChoice = SearchScope | 'harvest';

const CHOICES: readonly ScopeChoice[] = [...SCOPES, 'harvest'];
const LABELS: Readonly<Record<ScopeChoice, string>> = { ...SCOPE_LABELS, harvest: 'Harvest' };

/**
 * The two separate sides of the search (hunts on public land, statewide rules) and the harvest
 * results page. Harvest is a page of its own: choosing it, or a side from it, navigates.
 */
export function ScopeSwitch({
  scope,
  onChange,
  fullWidth,
}: {
  readonly scope: ScopeChoice;
  readonly onChange: (scope: ScopeChoice) => void;
  readonly fullWidth: boolean;
}): JSX.Element {
  return (
    <SegmentedControl
      aria-label="Show hunts or harvest"
      fullWidth={fullWidth}
      value={scope}
      onChange={(value) => {
        const next = CHOICES.find((s) => s === value);
        if (next) onChange(next);
      }}
      data={CHOICES.map((s) => ({ value: s, label: LABELS[s] }))}
    />
  );
}
