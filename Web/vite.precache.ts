import type { Plugin, Rolldown } from 'vite';
import { TRIP_PAGES } from './src/sw/addresses';

/**
 * Pages only signed-in people open, which most visitors never do: staff, account, friends and trips. (The sign-in pages
 * are small, and say so when offline.) `ON_DEMAND_ADDRESSES` (`src/sw/addresses.ts`) are their addresses.
 */
const ON_DEMAND_PAGES = /[\\/]src[\\/]pages[\\/](?:(?:admin|account|trips)[\\/]|FriendsPage\.)/;

/** Of those, the pages someone with a trip needs at a camp without signal (`TRIP_ADDRESSES`). */
const TRIP_PAGE_FILES = /[\\/]src[\\/]pages[\\/]trips[\\/]Trips?Page\./;

/** The map's worker, a file of its own that no chunk names: without it a trip's map draws nothing, not even its pins. */
const MAP_WORKER = /(?:^|\/)maplibre-gl-worker[^/]*\.mjs$/;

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

const filesOf = (chunk: BuiltChunk): string[] => [chunk.fileName, ...chunk.css];

/** The scripts and styles reached from some chunks, without going through one that `stopsAt` names. */
function reachedFrom(
  chunks: readonly BuiltChunk[],
  start: (chunk: BuiltChunk) => boolean,
  stopsAt: (chunk: BuiltChunk) => boolean,
): Set<string> {
  const byName = new Map(chunks.map((chunk) => [chunk.fileName, chunk]));
  const reached = new Set<string>();
  const waiting = chunks.filter(start);
  for (let chunk = waiting.pop(); chunk !== undefined; chunk = waiting.pop()) {
    if (reached.has(chunk.fileName) || stopsAt(chunk)) continue;
    for (const file of filesOf(chunk)) reached.add(file);
    for (const name of [...chunk.imports, ...chunk.dynamicImports]) {
      const next = byName.get(name);
      if (next) waiting.push(next);
    }
  }
  return reached;
}

const isPage = (chunk: BuiltChunk, pages: RegExp): boolean => pages.test(chunk.facadeModuleId ?? '');

/**
 * The scripts and styles only on-demand pages use: everything not reached from the entry without going through one of
 * those pages. Read from the finished chunks, so parts shared with a public page (a date picker) stay in, and parts
 * only staff pages share are left out whatever they are called.
 */
export function onDemandFiles(chunks: readonly BuiltChunk[]): Set<string> {
  const reached = reachedFrom(
    chunks,
    (chunk) => chunk.isEntry,
    (chunk) => isPage(chunk, ON_DEMAND_PAGES),
  );
  return new Set(chunks.flatMap(filesOf).filter((file) => !reached.has(file)));
}

/** Of those, what the trips' pages use: kept offline for someone who has a trip. */
export function tripFiles(chunks: readonly BuiltChunk[]): Set<string> {
  const onDemand = onDemandFiles(chunks);
  const reached = reachedFrom(
    chunks,
    (chunk) => isPage(chunk, TRIP_PAGE_FILES),
    // The entry leads to every page.
    (chunk) => chunk.isEntry || (isPage(chunk, ON_DEMAND_PAGES) && !isPage(chunk, TRIP_PAGE_FILES)),
  );
  return new Set([...reached].filter((file) => onDemand.has(file)));
}

interface ListedFile {
  url: string;
  revision?: string | null;
}

/**
 * Sorts the files the service worker is told of: what a first visit keeps, the trips' pages (marked `TRIP_PAGES`), and the
 * other on-demand pages, which it isn't told of. Those load from the network when opened.
 */
export function sortPrecache(): {
  readonly plugin: Plugin;
  readonly manifestTransform: <T extends ListedFile>(entries: T[]) => { manifest: T[]; warnings: string[] };
} {
  let onDemand = new Set<string>();
  let trips = new Set<string>();
  return {
    plugin: {
      name: 'sort-precache',
      apply: 'build',
      // After Vite has given each chunk its CSS files.
      enforce: 'post',
      generateBundle(_options, bundle) {
        const chunks = Object.values(bundle)
          .filter((file): file is Rolldown.OutputChunk => file.type === 'chunk')
          .map((chunk) => ({
            fileName: chunk.fileName,
            facadeModuleId: chunk.facadeModuleId,
            isEntry: chunk.isEntry,
            imports: chunk.imports,
            dynamicImports: chunk.dynamicImports,
            css: [...(chunk.viteMetadata?.importedCss ?? [])],
          }));
        onDemand = onDemandFiles(chunks);
        trips = tripFiles(chunks);
      },
    },
    manifestTransform: (entries) => ({
      manifest: entries.flatMap((entry) => {
        if (trips.has(entry.url) || MAP_WORKER.test(entry.url)) return [{ ...entry, revision: TRIP_PAGES }];
        return onDemand.has(entry.url) ? [] : [entry];
      }),
      warnings: [],
    }),
  };
}
