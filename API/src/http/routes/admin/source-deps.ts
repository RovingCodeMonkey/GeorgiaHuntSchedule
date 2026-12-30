import type { Context } from 'hono';
import { dataSourceDeps } from '../../../bootstrap.js';
import type { DataSourceDeps } from '../../../services/data-sources/types.js';
import type { AppEnv } from '../../types.js';

/** What the data source services need, from a request. */
export function sourceDeps(c: Context<AppEnv>): DataSourceDeps {
  const { deps, log } = c.var;
  return dataSourceDeps({
    config: deps.config,
    profile: deps.profile,
    logger: log,
    stores: deps.stores,
    harvestSource: deps.harvestSource ?? null,
    turkeySource: deps.turkeySource ?? null,
    wmaInfoSource: deps.wmaInfoSource ?? null,
    landOutlineSource: deps.landOutlineSource ?? null,
    jobs: deps.jobs ?? null,
    archive: deps.sourceArchive ?? null,
    probes: deps.sourceProbes ?? null,
  });
}
