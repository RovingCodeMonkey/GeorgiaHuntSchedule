/**
 * Mantine's styles come one file per component (`src/app/mantineStyles.ts` for the first page, the rest beside the
 * component on lazy pages). A forgotten one leaves a component unstyled without any error, so this reads the source: every
 * Mantine component a file uses, and every component Mantine builds it from, has its style loaded.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const mantineDir = (pkg: string): string => {
  const local = resolve(import.meta.dirname, '../../node_modules/@mantine', pkg);
  return existsSync(local) ? local : resolve(import.meta.dirname, '../../../node_modules/@mantine', pkg);
};

const SRC = resolve(import.meta.dirname, '../../src');
const STYLES = readdirSync(join(mantineDir('core'), 'styles'))
  .filter((file) => file.endsWith('.layer.css'))
  .map((file) => file.replace('.layer.css', ''));

const filesUnder = (folder: string, extension: RegExp): string[] =>
  readdirSync(folder, { recursive: true, encoding: 'utf8' })
    .filter((file) => extension.test(file))
    .map((file) => join(folder, file));

const coreModules = new Map(
  filesUnder(join(mantineDir('core'), 'esm'), /\.mjs$/).map((file) => [basename(file, '.mjs'), file] as const),
);

const read = remembered((file: string) => readFileSync(file, 'utf8'));

/** Many components share their parts: each file is read, and each component worked out, once. */
function remembered<T>(find: (key: string) => T): (key: string) => T {
  const found = new Map<string, T>();
  return (key) => {
    const known = found.get(key);
    if (known !== undefined) return known;
    const value = find(key);
    found.set(key, value);
    return value;
  };
}

/** The values (not types) a file imports by name from a package. */
function namesFrom(code: string, pkg: string): string[] {
  return [...code.matchAll(/import\s*\{([^}]*)\}\s*from\s*['"]([^'"]+)['"]/g)]
    .filter((match) => match[2] === pkg)
    .flatMap((match) => (match[1] ?? '').split(','))
    .map((name) => name.trim().split(/\s+as\s+/)[0] ?? '')
    .filter((name) => name !== '' && !name.startsWith('type '));
}

/** The components whose style a Mantine module needs: its own, and those of the modules it is built from. */
const stylesNeeded = remembered((start: string): Set<string> => {
  const needed = new Set<string>();
  const seen = new Set<string>();
  const waiting = [start];
  for (let file = waiting.pop(); file !== undefined; file = waiting.pop()) {
    if (seen.has(file)) continue;
    seen.add(file);
    const name = basename(file, '.mjs');
    if (/\.module(\.css)?$/.test(name)) {
      needed.add(name.replace(/\.module(\.css)?$/, ''));
      continue;
    }
    const code = read(file);
    for (const match of code.matchAll(/from\s*["'](\.[^"']+)["']/g)) {
      const next = resolve(dirname(file), match[1] ?? '');
      if (existsSync(next)) waiting.push(next);
    }
    for (const used of namesFrom(code, '@mantine/core')) {
      const next = coreModules.get(used);
      if (next) waiting.push(next);
    }
  }
  return new Set([...needed].filter((name) => STYLES.includes(name)));
});

const stylesImported = (code: string): string[] =>
  [...code.matchAll(/^import '@mantine\/core\/styles\/(\w+)\.layer\.css';$/gm)].map((match) => match[1] ?? '');

const firstPage = stylesImported(readFileSync(join(SRC, 'app/mantineStyles.ts'), 'utf8'));
const sources = filesUnder(SRC, /\.tsx?$/).map((path) => ({
  path: relative(SRC, path).replaceAll('\\', '/'),
  code: readFileSync(path, 'utf8'),
}));

describe('Mantine styles', () => {
  it('finds what a component is built from', () => {
    const select = stylesNeeded(coreModules.get('MultiSelect') ?? '');
    expect([...select]).toEqual(expect.arrayContaining(['Combobox', 'Input', 'Pill', 'PillsInput', 'Popover']));
  });

  it('are loaded for every component a file uses', () => {
    const missing = sources.flatMap(({ path, code }) => {
      const loaded = new Set([...firstPage, ...stylesImported(code)]);
      return namesFrom(code, '@mantine/core').flatMap((name) => {
        const module = coreModules.get(name);
        return module
          ? [...stylesNeeded(module)].filter((style) => !loaded.has(style)).map((style) => `${path}: ${style}`)
          : [];
      });
    });
    expect([...new Set(missing)]).toEqual([]);
  });

  it('are loaded for the notifications and date pickers too', () => {
    const packages = ['notifications', 'dates'].flatMap((pkg) => filesUnder(join(mantineDir(pkg), 'esm'), /\.mjs$/));
    const needed = new Set(packages.flatMap((file) => [...stylesNeeded(file)]));
    expect([...needed].filter((style) => !firstPage.includes(style))).toEqual([]);
  });

  it('come in a cascade layer, never as the styles of every component', () => {
    const wrong = sources.flatMap(({ path, code }) =>
      [...code.matchAll(/['"](@mantine\/[^'"]+\.css)['"]/g)]
        .map((match) => match[1] ?? '')
        .filter((file) => !file.endsWith('.layer.css') || file === '@mantine/core/styles.layer.css')
        .map((file) => `${path}: ${file}`),
    );
    expect(wrong).toEqual([]);
  });
});
