import type { Logger } from '../lib/logger.js';
import type { BookletPageDeps } from '../services/booklet-pages.js';
import type { AppDeps } from './types.js';

/** What drawing booklet page pictures needs, or null when this server keeps no archive (tests) or can't draw. */
export function pageDepsOf(deps: AppDeps, logger: Logger): BookletPageDeps | null {
  return deps.sourceArchive && deps.pageRenderer
    ? { stores: deps.stores, archive: deps.sourceArchive, renderer: deps.pageRenderer, logger }
    : null;
}
