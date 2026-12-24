import type { SourceKey } from '../../domain/data-sources.js';
import type { DataSourceDeps } from './types.js';

/**
 * The inputs staff applied and that still hold, oldest season first. A seed file shared by several loads
 * starts from the committed file with these on top, so that two applied one after the other are both in it.
 */
export async function staffInputs(
  key: SourceKey,
  seasons: readonly number[],
  deps: DataSourceDeps,
): Promise<unknown[]> {
  const inputs: unknown[] = [];
  for (const season of [...seasons].sort((a, b) => a - b)) {
    const load = await deps.stores.dataLoads.current(key, season);
    if (load && load.origin !== 'seed') inputs.push(load.input);
  }
  return inputs;
}
