import { useComputedColorScheme } from '@mantine/core';
import { useEffect } from 'react';
import { accentSwatch, DARK_BODY } from '../app/themes';
import { useUiStore } from '../state/ui';

/**
 * Mobile browsers colour their toolbar from <meta name="theme-color">: use the accent in
 * light mode and the page background in dark mode, so the toolbar matches the app.
 */
export function useThemeColorMeta(): void {
  const scheme = useComputedColorScheme('light');
  const accent = useUiStore((s) => s.accent);

  useEffect(() => {
    let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (!meta) {
      meta = document.createElement('meta');
      meta.name = 'theme-color';
      document.head.appendChild(meta);
    }
    meta.content = scheme === 'dark' ? DARK_BODY : accentSwatch(accent, 'light');
  }, [scheme, accent]);
}
