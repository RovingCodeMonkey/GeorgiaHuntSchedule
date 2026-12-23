import { useMediaQuery } from '@mantine/hooks';

/** Phone sizes (below 48em), and the style that gives a button there a 44 px tall target. */
export function useTouch(): { readonly phone: boolean; readonly touch: { minHeight: number } | undefined } {
  const phone = useMediaQuery('(max-width: 48em)', true, { getInitialValueInEffect: false });
  return { phone, touch: phone ? { minHeight: 44 } : undefined };
}
