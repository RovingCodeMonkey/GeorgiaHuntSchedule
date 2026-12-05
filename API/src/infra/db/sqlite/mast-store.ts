import { asc, eq, inArray } from 'drizzle-orm';
import {
  MAST_RATINGS,
  MastSeedSchema,
  type LandEcoregion,
  type MastEcoregion,
  type MastRating,
  type MastRatings,
  type MastRelation,
  type MastRouteLink,
  type MastSeed,
  type StoredMastSurvey,
} from '../../../domain/mast.js';
import type { MastStore } from '../../../domain/stores.js';
import type { SqliteDb } from './client.js';
import { settle } from './lookups.js';
import { harvestSources, landEcoregions, mastRatings, mastRouteLands } from './schema.js';

type RatingRow = typeof mastRatings.$inferSelect;

const asRating = (value: string | null): MastRating | null =>
  (MAST_RATINGS as readonly string[]).includes(value ?? '') ? (value as MastRating) : null;

const ratingsOf = (r: RatingRow): MastRatings => ({
  white_oak: asRating(r.whiteOak),
  red_oak: asRating(r.redOak),
  chestnut_oak: asRating(r.chestnutOak),
  total_oak: asRating(r.totalOak),
  hickory: asRating(r.hickory),
});

const columns = (r: MastRatings): Pick<RatingRow, 'whiteOak' | 'redOak' | 'chestnutOak' | 'totalOak' | 'hickory'> => ({
  whiteOak: r.white_oak,
  redOak: r.red_oak,
  chestnutOak: r.chestnut_oak,
  totalOak: r.total_oak,
  hickory: r.hickory,
});

export class SqliteMastStore implements MastStore {
  constructor(private readonly db: SqliteDb) {}

  replace(
    seed: MastSeed,
    links: readonly { readonly route: string; readonly landId: number; readonly relation: MastRelation }[],
  ): Promise<void> {
    return settle(() => {
      const valid = MastSeedSchema.parse(seed);
      this.db.transaction((tx) => {
        tx.delete(harvestSources).where(eq(harvestSources.key, valid.source.key)).run(); // its rows cascade
        const source = tx
          .insert(harvestSources)
          .values({
            key: valid.source.key,
            name: valid.source.name,
            url: valid.source.url,
            sourceJson: JSON.stringify(valid),
            importedAt: new Date().toISOString(),
          })
          .returning({ id: harvestSources.id })
          .get();

        for (const survey of valid.surveys) {
          const base = {
            sourceId: source.id,
            seasonStartYear: survey.season,
            surveyedOn: survey.surveyed_on,
            pdfUrl: survey.pdf,
          };
          const rows = [
            ...survey.routes.map((r) => ({ ...base, kind: 'route', name: r.route, ...columns(r) })),
            ...survey.ecoregions.map((r) => ({ ...base, kind: 'ecoregion', name: r.ecoregion, ...columns(r) })),
            { ...base, kind: 'total', name: 'north_georgia', ...columns(survey.north_georgia) },
          ];
          tx.insert(mastRatings).values(rows).run();
        }

        // One link per route and land; a land that is both a route's own and inside a region keeps 'own'.
        const unique = new Map<string, { route: string; landId: number; relation: MastRelation }>();
        for (const l of links) {
          const key = `${l.route}\u0000${String(l.landId)}`;
          if (!unique.has(key) || l.relation === 'own') unique.set(key, l);
        }
        const rows = [...unique.values()].map((l) => ({
          sourceId: source.id,
          route: l.route,
          publicLandId: l.landId,
          relation: l.relation,
        }));
        for (let i = 0; i < rows.length; i += 200)
          tx.insert(mastRouteLands)
            .values(rows.slice(i, i + 200))
            .run();
      });
    });
  }

  seasons(): Promise<number[]> {
    return settle(() =>
      this.db
        .selectDistinct({ season: mastRatings.seasonStartYear })
        .from(mastRatings)
        .orderBy(asc(mastRatings.seasonStartYear))
        .all()
        .map((r) => r.season),
    );
  }

  survey(season: number): Promise<StoredMastSurvey | null> {
    return settle(() => {
      const rows = this.db.select().from(mastRatings).where(eq(mastRatings.seasonStartYear, season)).all();
      const total = rows.find((r) => r.kind === 'total');
      if (!total) return null;
      const routes = new Map<string, MastRatings>();
      const ecoregions = new Map<MastEcoregion, MastRatings>();
      for (const r of rows) {
        if (r.kind === 'route') routes.set(r.name, ratingsOf(r));
        else if (r.kind === 'ecoregion') ecoregions.set(r.name as MastEcoregion, ratingsOf(r));
      }
      return {
        season,
        surveyedOn: total.surveyedOn,
        pdf: total.pdfUrl,
        routes,
        ecoregions,
        northGeorgia: ratingsOf(total),
      };
    });
  }

  routeLinks(landIds: readonly number[]): Promise<Map<number, MastRouteLink[]>> {
    return settle(() => {
      const out = new Map<number, MastRouteLink[]>();
      const ids = [...new Set(landIds)];
      for (let i = 0; i < ids.length; i += 500) {
        for (const r of this.db
          .select()
          .from(mastRouteLands)
          .where(inArray(mastRouteLands.publicLandId, ids.slice(i, i + 500)))
          .all()) {
          const list = out.get(r.publicLandId) ?? [];
          list.push({ route: r.route, relation: r.relation === 'own' ? 'own' : 'nearby' });
          out.set(r.publicLandId, list);
        }
      }
      for (const list of out.values()) {
        list.sort((a, b) =>
          a.relation === b.relation ? a.route.localeCompare(b.route) : a.relation === 'own' ? -1 : 1,
        );
      }
      return out;
    });
  }

  replaceLandEcoregions(ecoregions: ReadonlyMap<number, LandEcoregion>): Promise<void> {
    return settle(() => {
      const rows = [...ecoregions].map(([publicLandId, e]) => ({ publicLandId, l3Code: e.l3, l4Code: e.l4 }));
      this.db.transaction((tx) => {
        tx.delete(landEcoregions).run();
        for (let i = 0; i < rows.length; i += 300)
          tx.insert(landEcoregions)
            .values(rows.slice(i, i + 300))
            .run();
      });
    });
  }

  landEcoregions(landIds: readonly number[]): Promise<Map<number, LandEcoregion>> {
    return settle(() => {
      const out = new Map<number, LandEcoregion>();
      const ids = [...new Set(landIds)];
      for (let i = 0; i < ids.length; i += 500) {
        for (const r of this.db
          .select()
          .from(landEcoregions)
          .where(inArray(landEcoregions.publicLandId, ids.slice(i, i + 500)))
          .all()) {
          out.set(r.publicLandId, { l3: r.l3Code, l4: r.l4Code });
        }
      }
      return out;
    });
  }
}
