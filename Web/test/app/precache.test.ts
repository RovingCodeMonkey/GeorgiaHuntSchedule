import { describe, expect, it } from 'vitest';
import { ON_DEMAND_ADDRESSES, onDemandFiles, type BuiltChunk } from '../../vite.precache';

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
  it('are the staff and account pages and what only they use', () => {
    const chunks = [
      chunk('index', {
        isEntry: true,
        imports: js('react'),
        dynamicImports: js('AreaPage', 'AdminLayout', 'LoginPage', 'AccountPage'),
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
      chunk('AccountPage', {
        facadeModuleId: '/repo/Web/src/pages/account/AccountPage.tsx',
        imports: js('client', 'qr'),
      }),
      chunk('qr'),
      chunk('HuntPicker', { facadeModuleId: '/repo/Web/src/components/HuntPicker.tsx' }),
    ];
    expect([...onDemandFiles(chunks)].sort()).toEqual([
      'assets/AccountPage.js',
      'assets/AdminLayout.js',
      'assets/HuntPicker.js',
      'assets/NavLink.css',
      'assets/qr.js',
    ]);
  });

  it('belong to addresses opened from the network', () => {
    for (const path of ['/admin', '/admin/hunts', '/account', '/account/', '/account?tab=friends'])
      expect(path).toMatch(ON_DEMAND_ADDRESSES);
    for (const path of ['/hunt/georgia', '/login', '/accounts', '/hunt/georgia/area/8-admin'])
      expect(path).not.toMatch(ON_DEMAND_ADDRESSES);
  });
});
