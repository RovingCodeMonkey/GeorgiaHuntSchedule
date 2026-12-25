import { Stack } from '@mantine/core';
import type { JSX, ReactNode } from 'react';
import type { HuntDto } from '../../api/client';
import { huntSubject } from '../../report/problemMail';
import { ReportProblem } from '../ReportProblem';
import { HuntBooklet } from './BookletExcerpt';

/**
 * The end of a hunt's details, loaded when they first open: what the hunt was read from (the booklet's own words, or
 * `children` for a hunt DNR's or the Corps' rule makes) and "Report a problem".
 */
export default function HuntSource({
  hunt,
  enabled,
  size = 'xs',
  children,
}: {
  readonly hunt: HuntDto;
  readonly enabled: boolean;
  readonly size?: 'xs' | 'sm';
  readonly children?: ReactNode;
}): JSX.Element {
  return (
    <Stack gap={size === 'xs' ? 4 : 'sm'}>
      {children ?? <HuntBooklet hunt={hunt} enabled={enabled} size={size} />}
      <ReportProblem about={huntSubject(hunt)} size={size} />
    </Stack>
  );
}
