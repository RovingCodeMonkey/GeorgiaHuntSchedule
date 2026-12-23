import type { SourceKey } from '../../domain/data-sources.js';
import { antlers } from './antlers.js';
import { bear } from './bear.js';
import { corpsLands } from './corps-lands.js';
import { cwd } from './cwd.js';
import { deerRegistry } from './deer-registry.js';
import { landOutlines } from './land-outlines.js';
import { mast, mastRoutes } from './mast.js';
import { rut } from './rut.js';
import { turkey } from './turkey.js';
import { wmaInfo } from './wma-info.js';
import type { AnySourceAdapter } from './types.js';
import { wmaSummaries } from './wma-summaries.js';

/** One adapter per source, in the order the Data sources page lists them. */
export const DATA_SOURCES: Readonly<Record<SourceKey, AnySourceAdapter>> = {
  'wma-summaries': wmaSummaries,
  turkey,
  bear,
  'wma-info': wmaInfo,
  'land-outlines': landOutlines,
  'corps-lands': corpsLands,
  rut,
  'mast-routes': mastRoutes,
  mast,
  cwd,
  'deer-registry': deerRegistry,
  antlers,
};

export function adapterOf(key: SourceKey): AnySourceAdapter {
  return DATA_SOURCES[key];
}
