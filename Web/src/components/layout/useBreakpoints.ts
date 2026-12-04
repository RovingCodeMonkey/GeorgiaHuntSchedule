import { useMediaQuery } from '@mantine/hooks';

export interface Breakpoints {
  /** Desktop (≥ 75em): fixed filters sidebar, table, split views. */
  readonly isDesktop: boolean;
  /** Tablet and up (≥ 48em): two card columns, a wider drawer, the area timeline. */
  readonly isTablet: boolean;
}

/** The page layout breakpoints, read synchronously so the first render already has the right layout. */
export function useBreakpoints(): Breakpoints {
  const isDesktop = useMediaQuery('(min-width: 75em)', false, { getInitialValueInEffect: false });
  const isTablet = useMediaQuery('(min-width: 48em)', false, { getInitialValueInEffect: false });
  return { isDesktop, isTablet };
}
