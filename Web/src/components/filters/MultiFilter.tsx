import { MultiSelect, type ComboboxData } from '@mantine/core';
import type { JSX, ReactNode } from 'react';

export interface MultiFilterProps {
  readonly label: string;
  readonly data: ComboboxData;
  readonly value: readonly string[] | undefined;
  readonly onChange: (values: string[]) => void;
  readonly description?: ReactNode;
  readonly loading?: boolean;
}

/** A searchable multi-select where "nothing selected" means all. */
export function MultiFilter({
  label,
  data,
  value,
  onChange,
  description,
  loading = false,
}: MultiFilterProps): JSX.Element {
  return (
    <MultiSelect
      label={label}
      description={description}
      data={data}
      value={[...(value ?? [])]}
      onChange={onChange}
      placeholder={value?.length ? undefined : loading ? 'Loading…' : 'All'}
      searchable
      clearable
      hidePickedOptions
      nothingFoundMessage="No matches"
      maxDropdownHeight={300}
      comboboxProps={{ shadow: 'md' }}
      disabled={loading}
    />
  );
}
