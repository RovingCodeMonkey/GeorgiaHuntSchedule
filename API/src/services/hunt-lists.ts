import { UnauthorizedError } from '../domain/errors.js';
import type { HuntSearchInput } from '../domain/hunt-search.js';
import { foldAreas } from '../domain/hunt-areas.js';
import { defaultSort, foldClusters, orderHunts, type PlacedHunt } from '../domain/hunt-order.js';
import { markBoost } from '../domain/recommend.js';
import type {
  HuntAreaResult,
  HuntCluster,
  HuntFacts,
  HuntFilter,
  LandHuntSummary,
  LocationSummary,
  MarkedHunt,
  Stores,
} from '../domain/stores.js';
import type { TrophyRule } from '../domain/antlers.js';
import { stableJson } from '../lib/stable-json.js';
import type { LandRut } from '../domain/rut.js';
import { antlerSortData, landsAsPoints, sortsByMarks, type HuntLocations } from './hunt-search.js';
import { landRuts } from './rut.js';

/**
 * Values the app keeps in memory until the public data changes (`http/response-cache.ts`). Everyone shares them, so
 * neither a key nor a value may say anything about a location, a user or their marks.
 */
export interface SharedMemory {
  /** The public data's version now. */
  version(): Promise<string>;
  /** One of a few things kept for as long as the data stays the same. */
  keep<T>(key: string, build: () => Promise<T>): Promise<T>;
  /** One of many, dropped when unused or when room is short; `bytes` is about how much room it takes. */
  keepWhileUsed<T>(key: string, build: () => Promise<T>, bytes: (value: T) => number): Promise<T>;
}

/** A search answered from the shared lists: its filters, point and marks. `viewer` is needed with `marks`. */
type ListedSearch = Pick<HuntSearchInput, 'filter' | 'near' | 'marks'>;

interface ListDeps {
  readonly stores: Stores;
  readonly memory: SharedMemory;
  /** The profile's rule, for the antler sorts. */
  readonly trophy: TrophyRule;
}

/** One page of a listed search, in order: ids only, as the hunts' cards are shared too. */
export interface ListedPage {
  readonly total: number;
  readonly huntTotal: number;
  /** The page's clusters when the search picked an animal group, else null. */
  readonly clusters: readonly HuntCluster[] | null;
  /** The page's hunts (every hunt of its clusters), with their miles. */
  readonly hunts: readonly { readonly id: number; readonly miles: number | null }[];
}

/**
 * Runs `work` and returns its answer only if the public data stayed the same throughout, else null. The work reads
 * several shared values one after another, which could otherwise come from before and after a change.
 */
export async function whileUnchanged<T>(memory: SharedMemory, work: () => Promise<T>): Promise<T | null> {
  const version = await memory.version();
  const answer = await work();
  return (await memory.version()) === version ? answer : null;
}

/**
 * Answers searches that depend on a location or on someone's marks without a query of their own. What everyone has in
 * common is shared: which hunts match the filters, and what each sort needs to know of a hunt. The distances, the marks
 * and the order are worked out for this one search and never kept. Gives the same answers as `searchHunts`,
 * `searchHuntClusters` and `searchHuntAreas`. Use inside `whileUnchanged`.
 */
export class HuntLists {
  private constructor(
    private readonly deps: ListDeps,
    private readonly search: Omit<ListedSearch, 'filter'>,
    private readonly distances: ReadonlyMap<number, number> | null,
    private readonly marks: ReadonlyMap<number, MarkedHunt>,
  ) {}

  /** Readies the lists for one person's point and marks. Asking for `marks` without a viewer is refused (401). */
  static async open(deps: ListDeps, search: Omit<ListedSearch, 'filter'>, viewer: string | null): Promise<HuntLists> {
    if (search.marks && viewer === null) throw new UnauthorizedError('Sign in to see your marked hunts');
    const [distances, marks] = await Promise.all([
      search.near ? deps.stores.publicLands.landDistances(search.near) : null,
      viewer === null ? new Map<number, MarkedHunt>() : deps.stores.marks.byHunt(viewer),
    ]);
    return new HuntLists(deps, search, distances, marks);
  }

  /** The hunts that match the filter, within the radius and with the marks asked for. */
  private async matches(filter: HuntSearchInput['filter']): Promise<HuntFacts[]> {
    const { near, marks: shown } = this.search;
    const inRadius = near?.radiusMiles === undefined ? null : this.distances;
    const out: HuntFacts[] = [];
    const [ids, factsOf] = await Promise.all([this.list(filter), this.facts(filter.seasonStartYears ?? [])]);
    for (const id of ids) {
      const hunt = factsOf(id);
      // Missing only when the data has just changed: `whileUnchanged` then drops the answer.
      if (!hunt) continue;
      if (inRadius && (hunt.publicLandId === null || !inRadius.has(hunt.publicLandId))) continue;
      if (shown && !shown.includes(this.marks.get(id)?.status ?? 'none')) continue;
      out.push(hunt);
    }
    return out;
  }

  /** Looks a hunt of these hunt years (none given: every year) up. Read a year at a time, as nearly every search has one. */
  private async facts(asked: readonly number[]): Promise<(id: number) => HuntFacts | undefined> {
    const { stores, memory, trophy } = this.deps;
    // Only years we hold are kept: nobody can fill the memory with made-up ones.
    const held = await memory.keep('hunt-years', () => stores.hunts.seasons());
    const years = asked.length > 0 ? held.filter((year) => asked.includes(year)) : held;
    const byYear = await Promise.all(
      years.map((year) =>
        memory.keep(`hunt-facts:${String(year)}`, async () => {
          const facts = await stores.hunts.huntFacts(year, await antlerSortData(stores, trophy));
          return new Map(facts.map((f) => [f.id, f]));
        }),
      ),
    );
    return (id) => {
      for (const facts of byYear) {
        const found = facts.get(id);
        if (found) return found;
      }
      return undefined;
    };
  }

  /** The ids of the hunts matching the filter alone: the same for everyone, so shared. */
  private list(filter: HuntFilter): Promise<Int32Array> {
    // Groups only fold the results; their animals are in the filter.
    const { clusterGroups: _groups, ...shared } = filter;
    return this.deps.memory.keepWhileUsed(
      stableJson({ kind: 'hunt-list', filter: shared }),
      async () => Int32Array.from(await this.deps.stores.hunts.huntIds(shared)),
      (ids) => ids.byteLength,
    );
  }

  async count(filter: HuntSearchInput['filter']): Promise<number> {
    return (await this.matches(filter)).length;
  }

  private milesTo(landId: number | null): number | null {
    return landId === null ? null : (this.distances?.get(landId) ?? null);
  }

  /** The matching hunts in the search's order. */
  private async ordered({ filter, sort }: Pick<HuntSearchInput, 'filter' | 'sort'>): Promise<PlacedHunt[]> {
    const hasPoint = this.distances !== null;
    const order = sort.length > 0 ? sort : defaultSort(hasPoint);
    const boostOf = sortsByMarks({ sort: order }) ? this.boosts() : () => 1;
    const placed = (await this.matches(filter)).map((facts): PlacedHunt => ({
      facts,
      miles: this.milesTo(facts.publicLandId),
      boost: boostOf(facts),
    }));
    return orderHunts(placed, order, hasPoint);
  }

  /** One page of areas, as `searchHuntAreas` gives them. */
  async areas({ filter, sort, limit, offset }: Omit<HuntSearchInput, 'near' | 'marks'>): Promise<HuntAreaResult> {
    const ordered = await this.ordered({ filter, sort });
    const areas = foldAreas(ordered.map((h) => h.facts));
    return {
      total: areas.length,
      huntTotal: ordered.length,
      areas: areas.slice(offset, offset + limit).map((area) => ({ ...area, miles: this.milesTo(area.publicLandId) })),
    };
  }

  async page({ filter, sort, limit, offset }: Omit<HuntSearchInput, 'near' | 'marks'>): Promise<ListedPage> {
    const ordered = await this.ordered({ filter, sort });

    if (!filter.clusterGroups?.length) {
      const hunts = ordered.slice(offset, offset + limit).map((h) => ({ id: h.facts.id, miles: h.miles }));
      return { total: ordered.length, huntTotal: ordered.length, clusters: null, hunts };
    }
    const all = foldClusters(
      ordered.map((h) => h.facts),
      filter.clusterGroups,
    );
    const clusters = all.slice(offset, offset + limit);
    const miles = new Map(ordered.map((h) => [h.facts.id, h.miles]));
    const hunts = clusters.flatMap((c) => c.huntIds).map((id) => ({ id, miles: miles.get(id) ?? null }));
    return { total: all.length, huntTotal: ordered.length, clusters, hunts };
  }

  /** The lands with matching hunts as map points, as `locationsForSearch` gives them. */
  async locations(filter: HuntSearchInput['filter']): Promise<HuntLocations> {
    const summary = await this.landSummary(filter);
    return landsAsPoints(this.deps.stores, filter, summary, this.distances, (ids) => this.ruts(ids));
  }

  /** Each land's rut (null without one), kept as lands come up: reading them is most of a map's work. */
  private async ruts(landIds: readonly number[]): Promise<ReadonlyMap<number, LandRut | null>> {
    const { stores, memory } = this.deps;
    const kept = await memory.keep('land-ruts', () => Promise.resolve(new Map<number, LandRut | null>()));
    const missing = landIds.filter((id) => !kept.has(id));
    if (missing.length > 0) {
      const found = await landRuts(stores, missing);
      for (const id of missing) kept.set(id, found.get(id) ?? null);
    }
    // Only the lands asked for: the kept ones are what other searches needed too.
    return new Map(landIds.map((id) => [id, kept.get(id) ?? null]));
  }

  /** The matching hunts per public land, as `HuntStore.locationSummary`. */
  private async landSummary(filter: HuntSearchInput['filter']): Promise<LocationSummary> {
    const byLand = new Map<number, { huntCount: number; animals: Set<string>; archeryOnly: boolean }>();
    let unmapped = 0;
    for (const hunt of await this.matches(filter)) {
      if (hunt.publicLandId === null) {
        unmapped += 1;
        continue;
      }
      let land = byLand.get(hunt.publicLandId);
      if (!land) {
        land = { huntCount: 0, animals: new Set(), archeryOnly: false };
        byLand.set(hunt.publicLandId, land);
      }
      land.huntCount += 1;
      land.animals.add(hunt.animal);
      land.archeryOnly ||= hunt.archeryOnly;
    }
    const lands = [...byLand]
      .sort(([a], [b]) => a - b)
      .map(([publicLandId, land]): LandHuntSummary => ({
        publicLandId,
        huntCount: land.huntCount,
        animals: [...land.animals].sort((a, b) => (a < b ? -1 : 1)),
        archeryOnly: land.archeryOnly,
      }));
    return { lands, unmapped };
  }

  /** What the viewer's marks multiply a hunt's scores by. */
  private boosts(): (hunt: HuntFacts) => number {
    const lands = new Set<number>();
    for (const { status, publicLandId } of this.marks.values()) {
      if (publicLandId !== null && status !== 'ignored') lands.add(publicLandId);
    }
    return (hunt) =>
      markBoost(this.marks.get(hunt.id)?.status ?? null, hunt.publicLandId !== null && lands.has(hunt.publicLandId));
  }
}
