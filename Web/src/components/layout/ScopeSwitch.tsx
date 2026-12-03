import { SegmentedControl } from '@mantine/core';
import type { JSX } from 'react';
import type { SearchScope } from '../../api/client';
import { SCOPE_LABELS, SCOPES } from '../../search/schema';

/** The two separate sides of the search: hunts on public land, and statewide rules. */
export function ScopeSwitch({
  scope,
  onChange,
  fullWidth,
}: {
  readonly scope: SearchScope;
  readonly onChange: (scope: SearchScope) => void;
  readonly fullWidth: boolean;
}): JSX.Element {
  return (
    <SegmentedControl
      aria-label="Hunts to search"
      fullWidth={fullWidth}
      value={scope}
      onChange={(value) => {
        const next = SCOPES.find((s) => s === value);
        if (next) onChange(next);
      }}
      data={SCOPES.map((s) => ({ value: s, label: SCOPE_LABELS[s] }))}
    />
  );
}
