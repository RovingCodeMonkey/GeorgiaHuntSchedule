import { Anchor } from '@mantine/core';
import type { JSX } from 'react';
import { useAllFilterOptions } from '../api/queries';
import { problemMail, type ProblemSubject } from '../report/problemMail';

/**
 * "Report a problem": starts an email to the site's owner that names the area, hunt and year. Nothing while the site has
 * no address to write to. Loaded with the area page and a hunt's details, never with the first page.
 */
export function ReportProblem({
  about,
  size = 'sm',
}: {
  readonly about: ProblemSubject;
  readonly size?: 'xs' | 'sm';
}): JSX.Element | null {
  const address = useAllFilterOptions().data?.contactEmail;
  if (!address) return null;
  return (
    <Anchor href={problemMail(address, about, window.location.origin)} size={size} underline="always" w="fit-content">
      Report a problem
    </Anchor>
  );
}
