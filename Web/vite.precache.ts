import type { Plugin, Rolldown } from 'vite';

/**
 * Pages only signed-in people open, which most visitors never do: staff, account, friends and trips. (The sign-in pages
 * are small, and say so when offline.) The trips' check-ins will need their pages offline (Trips Stage 2) and take them
 * off this list, for those who use them.
 */
const ON_DEMAND_PAGES = /[\\/]src[\\/]pages[\\/](?:(?:admin|account|trips)[\\/]|FriendsPage\.)/;

/**
 * The addresses of those pages. The service worker must open them from the network: its own copy of the app may be of
 * an earlier release, whose files for these pages are neither kept offline nor on the server any more.
 */
export const ON_DEMAND_ADDRESSES = /^\/(admin|account|friends|trips|t)([/?#]|$)/;

/** The parts of a built chunk that say where it is used. */
export interface BuiltChunk {
  readonly fileName: string;
  /** The module a lazy import (or the page itself) loads this chunk for. */
  readonly facadeModuleId: string | null;
  readonly isEntry: boolean;
  readonly imports: readonly string[];
  readonly dynamicImports: readonly string[];
  readonly css: readonly string[];
}

/**
 * The scripts and styles only on-demand pages use: everything not reached from the entry without going through one of
 * those pages. Read from the finished chunks, so parts shared with a public page (a date picker) stay in, and parts
 * only staff pages share are left out whatever they are called.
 */
export function onDemandFiles(chunks: readonly BuiltChunk[]): Set<string> {
  const byName = new Map(chunks.map((chunk) => [chunk.fileName, chunk]));
  const files = (chunk: BuiltChunk): string[] => [chunk.fileName, ...chunk.css];
  const reached = new Set<string>();
  const waiting = chunks.filter((chunk) => chunk.isEntry);
  for (let chunk = waiting.pop(); chunk !== undefined; chunk = waiting.pop()) {
    if (reached.has(chunk.fileName) || ON_DEMAND_PAGES.test(chunk.facadeModuleId ?? '')) continue;
    for (const file of files(chunk)) reached.add(file);
    for (const name of [...chunk.imports, ...chunk.dynamicImports]) {
      const next = byName.get(name);
      if (next) waiting.push(next);
    }
  }
  return new Set(chunks.flatMap(files).filter((file) => !reached.has(file)));
}

/**
 * Keeps on-demand pages out of what the service worker downloads on a first visit (Workbox's precache). They load from
 * the network when opened, as everything did before there was a service worker.
 */
export function precachePublicPages(): {
  readonly plugin: Plugin;
  readonly manifestTransform: <T extends { url: string }>(entries: T[]) => { manifest: T[]; warnings: string[] };
} {
  let skipped = new Set<string>();
  return {
    plugin: {
      name: 'precache-public-pages',
      apply: 'build',
      // After Vite has given each chunk its CSS files.
      enforce: 'post',
      generateBundle(_options, bundle) {
        const chunks = Object.values(bundle).filter((file): file is Rolldown.OutputChunk => file.type === 'chunk');
        skipped = onDemandFiles(
          chunks.map((chunk) => ({
            fileName: chunk.fileName,
            facadeModuleId: chunk.facadeModuleId,
            isEntry: chunk.isEntry,
            imports: chunk.imports,
            dynamicImports: chunk.dynamicImports,
            css: [...(chunk.viteMetadata?.importedCss ?? [])],
          })),
        );
      },
    },
    manifestTransform: (entries) => ({ manifest: entries.filter((entry) => !skipped.has(entry.url)), warnings: [] }),
  };
}
