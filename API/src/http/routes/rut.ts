import { Hono } from 'hono';
import { RUT_STAGES, type RutCounty, type RutStageKey } from '../../domain/rut.js';
import { cachedJson } from '../response-cache.js';
import type { AppEnv } from '../types.js';

/** The rut map in use: where it comes from, the stage offsets, and every county's peak week. */
export interface RutResponse {
  /** null when no rut map is stored. */
  readonly source: RutSourceDto | null;
  /** Days from the peak week's first day (`from`..`to`, inclusive), in order. */
  readonly stages: readonly { key: RutStageKey; label: string; from: number; to: number }[];
  /** Sorted by county name. */
  readonly counties: readonly RutCounty[];
}

export interface RutSourceDto {
  readonly key: string;
  readonly name: string;
  readonly url: string;
  readonly pdf: string | null;
  readonly method: string | null;
}

/**
 * GET /api/rut — Georgia DNR's county rut map (about 6 KB) for the legend, the Statewide map and
 * the "About the rut map" text. Revalidated by ETag: staff may load a newer map.
 */
export const rutRoutes = new Hono<AppEnv>().get('/', (c) => {
  const build = async (): Promise<RutResponse> => {
    const seed = await c.var.deps.stores.rut.active();
    return {
      source: seed && {
        key: seed.source.key,
        name: seed.source.name,
        url: seed.source.url,
        pdf: seed.source.pdf ?? null,
        method: seed.source.method ?? null,
      },
      stages: RUT_STAGES.map(({ key, label, from, to }) => ({ key, label, from, to })),
      counties: seed?.counties ?? [],
    };
  };
  return cachedJson(c, { part: 'long', key: 'rut' }, build, { revalidate: true });
});
