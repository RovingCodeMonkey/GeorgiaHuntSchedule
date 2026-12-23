import { describe, expect, it } from 'vitest';
import { onDemandFiles, type BuiltChunk } from '../../vite.precache';

const chunk = (name: string, given: Partial<Omit<BuiltChunk, 'fileName'>> = {}): BuiltChunk => ({
  fileName: `assets/${name}.js`,
  facadeModuleId: null,
  isEntry: false,
  imports: [],
  dynamicImports: [],
  css: [],
  ...given,
});
const js = (...names: string[]) => names.map((name) => `assets/${name}.js`);

describe('files left out of the first visit’s offline download', () => {
  it('are the staff, account and sign-in pages and what only they use', () => {
    const chunks = [
      chunk('index', {
        isEntry: true,
        imports: js('react'),
        dynamicImports: js('AreaPage', 'AdminLayout', 'LoginPage'),
      }),
      chunk('react'),
      chunk('AreaPage', {
        facadeModuleId: 'D:/repo/Web/src/pages/AreaPage.tsx',
        imports: js('react', 'dates'),
        dynamicImports: js('maplibre'),
        css: ['assets/Tabs.css'],
      }),
      chunk('maplibre'),
      chunk('dates', { css: ['assets/dates.css'] }),
      chunk('AdminLayout', {
        facadeModuleId: 'D:\\repo\\Web\\src\\pages\\admin\\AdminLayout.tsx',
        imports: js('react', 'dates', 'client'),
        dynamicImports: js('HuntPicker'),
        css: ['assets/NavLink.css', 'assets/Tabs.css'],
      }),
      chunk('LoginPage', { facadeModuleId: '/repo/Web/src/pages/auth/LoginPage.tsx', imports: js('client') }),
      chunk('client'),
      chunk('HuntPicker', { facadeModuleId: '/repo/Web/src/components/HuntPicker.tsx' }),
    ];
    expect([...onDemandFiles(chunks)].sort()).toEqual([
      'assets/AdminLayout.js',
      'assets/HuntPicker.js',
      'assets/LoginPage.js',
      'assets/NavLink.css',
      'assets/client.js',
    ]);
  });
});
