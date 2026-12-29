import { Select, type StyleProp } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import type { JSX } from 'react';
import { seasonLabel, seasonLabelShort } from '../../search/format';

export interface SeasonSelectProps {
  readonly seasons: readonly number[];
  readonly season: number | null;
  readonly onChange: (season: number) => void;
  /** Its accessible name: "Hunt year", "Harvest season". */
  readonly label: string;
  readonly w?: StyleProp<number | string>;
}

/** A hunt year or harvest season picker, newest first: "2026–27" on phones, "2026–2027" where there is room. */
export function SeasonSelect({
  seasons,
  season,
  onChange,
  label,
  w = { base: 96, sm: 150 },
}: SeasonSelectProps): JSX.Element {
  const isNarrow = useMediaQuery('(max-width: 36em)');
  return (
    <Select
      aria-label={label}
      size="sm"
      w={w}
      data={[...seasons]
        .reverse()
        .map((s) => ({ value: String(s), label: isNarrow ? seasonLabelShort(s) : seasonLabel(s) }))}
      value={season === null ? null : String(season)}
      onChange={(value) => {
        if (value) onChange(Number(value));
      }}
      allowDeselect={false}
      // Phones: slimmer padding and chevron, so "2026–27" fits the narrow box.
      {...(isNarrow && { rightSectionWidth: 26, styles: { input: { paddingInlineStart: 8 } } })}
      // Until the years are known. The box is made for a year, too narrow for "Harvest season".
      placeholder="Year"
      comboboxProps={{ shadow: 'md' }}
    />
  );
}
