import type { SourceKey } from '../../domain/data-sources.js';
import { cwd } from './cwd.js';
import { turkey } from './turkey.js';
import type { AnySourceAdapter } from './types.js';
import { wmaSummaries } from './wma-summaries.js';

/** One adapter per source, in the order the Data sources page lists them. */
export const DATA_SOURCES: Readonly<Record<SourceKey, AnySourceAdapter>> = {
  'wma-summaries': wmaSummaries,
  turkey,
  cwd,
};

export function adapterOf(key: SourceKey): AnySourceAdapter {
  return DATA_SOURCES[key];
}
