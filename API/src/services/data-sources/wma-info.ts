/**
 * Georgia DNR's property layer (`WMA_HuntingOpportunities`): camping, ADA access, a boat ramp and
 * DNR's own page per property, one load for the whole layer (no season). Committed as
 * `seed/wma-info.json`. Staff can set a land's amenities themselves on the admin land page
 * (`public_land_amenities`): a load never changes those, and its preview says which lands keep
 * them. The daily check asks the layer when it was last edited (monthly) and downloads it only then.
 */
import { WMA_INFO_URL } from '../../config/defaults.js';
import { EMPTY_PROBE } from '../../domain/data-checks.js';
import { MAX_PREVIEW_CHANGES, type CellValue } from '../../domain/data-sources.js';
import { NotFoundError } from '../../domain/errors.js';
import {
  dnrInfoByLand,
  WMA_INFO_SOURCE_KEY,
  WmaInfoSeedSchema,
  type DnrInfo,
  type WmaInfoSeed,
} from '../../domain/wma-info.js';
import { importWmaInfo, matchWmaInfo } from '../wma-info.js';
import { defineSource, diffRows, sha256, type DataSourceDeps } from './types.js';

/** A load that changes more lands than this at once is worth a second look. */
const MANY_CHANGED = 25;

export const wmaInfo = defineSource<WmaInfoSeed>({
  key: 'wma-info',
  name: 'WMA amenities (DNR)',
  description: 'Camping, ADA access, boat ramps and DNR’s page for each WMA and property (the area page’s DNR info).',
  publisher: 'Georgia DNR',
  seasonal: false,
  inputSchema: WmaInfoSeedSchema,

  // What DNR listed, not when we asked.
  inputHash: ({ fetched_at: _fetchedAt, ...seed }) => sha256(JSON.stringify(seed)),

  canFetch: (deps) => deps.wmaInfoSource !== null,

  async fetch(_season, deps) {
    if (!deps.wmaInfoSource) throw new NotFoundError('DNR fetches are turned off on this server');
    const input = await deps.wmaInfoSource.fetch();
    return {
      input,
      sourceUrl: WMA_INFO_URL,
      files: [{ bytes: new TextEncoder().encode(JSON.stringify(input)), ext: 'json' }],
    };
  },

  check: {
    canCheck: (deps) => deps.wmaInfoSource !== null,
    // DNR changes the layer rarely.
    everyDays: () => 30,
    async run(ctx) {
      const source = ctx.deps.wmaInfoSource;
      if (!source) throw new NotFoundError('DNR fetches are turned off on this server');
      const previous = ctx.previous.layer ?? EMPTY_PROBE;
      const edited = await ctx.probes.layerEdited(WMA_INFO_URL);
      const probes = { layer: { ...EMPTY_PROBE, dataLastEdit: edited } };
      if (edited !== null && edited === previous.dataLastEdit) {
        return { probes, changed: false, found: [], note: null, message: 'The layer hasn’t changed' };
      }
      // Moved, or the layer doesn't say: one download; staging skips it when it is what we hold.
      ctx.spend();
      const input = await source.fetch();
      return {
        probes,
        changed: true,
        found: [
          {
            season: null,
            fetched: {
              input,
              sourceUrl: WMA_INFO_URL,
              files: [{ bytes: new TextEncoder().encode(JSON.stringify(input)), ext: 'json' }],
            },
          },
        ],
        note: null,
        message: edited === null ? 'The layer doesn’t say when it changed; downloaded it' : 'The layer changed',
      };
    },
  },

  async preview(input, _season, deps) {
    const matches = await matchWmaInfo(deps.stores, input, deps.profile);
    const lands = await deps.stores.publicLands.listDetailed();
    const landNames = new Map(lands.map((l) => [l.id, l.name]));
    const staff = await deps.stores.dnrInfo.staffAmenities();

    const stored = await storedSeed(deps);
    const before = stored
      ? rows(dnrInfoByLand(stored, (await matchWmaInfo(deps.stores, stored, deps.profile)).lands), landNames)
      : new Map<string, Row>();
    const afterInfo = dnrInfoByLand(input, matches.lands);
    const after = rows(afterInfo, landNames);
    const diff = diffRows(before, after, MAX_PREVIEW_CHANGES);

    // Lands whose DNR values change but which show staff's.
    const kept = [...staff.keys()]
      .filter((id) => {
        const key = `land:${String(id)}`;
        return JSON.stringify(before.get(key)?.cells) !== JSON.stringify(after.get(key)?.cells);
      })
      .map((id) => landNames.get(id) ?? String(id))
      .sort((a, b) => a.localeCompare(b));
    const warnings: string[] = [];
    if (kept.length > 0) {
      warnings.push(`Set by staff, so DNR’s new values won’t show there: ${kept.join(', ')}`);
    }
    const moved = diff.counts.added + diff.counts.changed + diff.counts.removed;
    if (stored && moved > MANY_CHANGED) {
      warnings.push(`${String(moved)} lands change at once: check a few against DNR’s pages`);
    }
    const errors = input.rows.length === 0 ? ['DNR’s layer listed no properties'] : [];

    return {
      ...diff,
      facts: [
        { label: 'DNR properties', value: input.rows.length },
        { label: 'Public lands matched', value: afterInfo.size },
        { label: 'With camping', value: [...afterInfo.values()].filter((i) => i.camping).length },
        { label: 'With a boat ramp', value: [...afterInfo.values()].filter((i) => i.boat_ramp).length },
        { label: 'Lands set by staff (kept)', value: staff.size },
      ],
      notMatched: matches.unmatched,
      looseMatches: matches.loose,
      errors,
      warnings,
    };
  },

  async apply(input, _season, deps) {
    await importWmaInfo(deps.stores, input, deps.profile);
  },

  storedSeasons: () => Promise.resolve([]),

  async hasData(_season, deps) {
    return (await deps.stores.areaHarvest.storedSeed(WMA_INFO_SOURCE_KEY)) !== null;
  },

  async seeds(deps) {
    const seed = await deps.wmaInfoSeeds?.read();
    return seed ? [{ season: null, input: seed, sourceUrl: WMA_INFO_URL }] : [];
  },

  seedFile(input, _season, _meta, deps: DataSourceDeps) {
    if (!deps.wmaInfoSeeds) throw new NotFoundError('Seed files are not available on this server');
    return deps.wmaInfoSeeds.text(input);
  },
});

/** The layer as last stored (null: never loaded). */
async function storedSeed(deps: DataSourceDeps): Promise<WmaInfoSeed | null> {
  const text = await deps.stores.areaHarvest.storedSeed(WMA_INFO_SOURCE_KEY);
  if (text === null) return null;
  const parsed = WmaInfoSeedSchema.safeParse(JSON.parse(text));
  return parsed.success ? parsed.data : null;
}

interface Row {
  label: string;
  cells: Record<string, CellValue>;
}

const yesNo = (flag: boolean): string => (flag ? 'Yes' : 'No');

/** One row per public land, keyed by its id. */
function rows(byLand: ReadonlyMap<number, DnrInfo>, landNames: ReadonlyMap<number, string>): Map<string, Row> {
  return new Map(
    [...byLand].map(([id, info]) => [
      `land:${String(id)}`,
      {
        label: landNames.get(id) ?? info.source_names.join('; '),
        cells: {
          Camping: yesNo(info.camping),
          'ADA access': yesNo(info.ada),
          'Boat ramp': yesNo(info.boat_ramp),
          'DNR page': info.dnr_url,
          Lodging: info.lodging_url,
          'DNR name': info.source_names.join('; '),
        },
      },
    ]),
  );
}
