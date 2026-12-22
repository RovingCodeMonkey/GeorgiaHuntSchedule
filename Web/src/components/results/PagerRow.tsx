import { Group, Pagination, Select } from '@mantine/core';
import type { JSX } from 'react';
import { PAGE_SIZES } from '../../search/schema';
import { pagerControlProps } from './pagerControlProps';

export interface PagerRowProps {
  readonly pages: number;
  readonly page: number;
  readonly pageSize: number;
  /** Page 1 is sent as undefined, so URLs stay short. */
  readonly onPage: (page: number | undefined) => void;
  readonly onPageSize: (pageSize: number | undefined) => void;
}

/** Pages and the "per page" choice under a list of results. */
export function PagerRow({ pages, page, pageSize, onPage, onPageSize }: PagerRowProps): JSX.Element {
  return (
    <Group justify="space-between" gap="xs" mt="xs">
      <Pagination
        total={pages}
        value={page}
        onChange={(next) => {
          onPage(next === 1 ? undefined : next);
        }}
        size="sm"
        siblings={1}
        boundaries={1}
        getControlProps={pagerControlProps}
      />
      <Select
        aria-label="Results per page"
        size="xs"
        w={110}
        data={PAGE_SIZES.map((n) => ({ value: String(n), label: `${String(n)} / page` }))}
        value={String(pageSize)}
        allowDeselect={false}
        onChange={(value) => {
          onPageSize(value === null ? undefined : Number(value));
        }}
      />
    </Group>
  );
}
