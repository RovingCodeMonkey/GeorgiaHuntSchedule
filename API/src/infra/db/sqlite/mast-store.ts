import { and, asc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import {
  MAST_FORMAT,
  MAST_RATINGS,
  MAST_SOURCE,
  MAST_SOURCE_KEY,
  MastRouteSchema,
  MastSeedSchema,
  MastSurveySchema,
  type LandEcoregion,
  type MastEcoregion,
  type MastRating,
  type MastRatings,
  type MastRelation,
  type MastRoute,
  type MastRouteLink,
  type MastSeed,
  type MastSurvey,
  type StoredMastSurvey,
} from '../../../domain/mast.js';
import type { MastStore } from '../../../domain/stores.js';
import type { SqliteDb } from './client.js';
import { settle } from './lookups.js';
import { harvestSources, landEcoregions, mastRatings, mastRouteLands, seedFiles } from './schema.js';

/** `seed_files` key of the fingerprint the lands' ecoregions were placed from. */
const LAND_ECOREGIONS_KEY = 'land-ecoregions';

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

type Tx = Parameters<Parameters<SqliteDb['transaction']>[0]>[0];

/** The stored copy: the route table and every survey (not checked against each other here). */
const StoredCopySchema = z.object({
  routes: z.array(MastRouteSchema),
  surveys: z.array(MastSurveySchema),
});
type StoredCopy = z.infer<typeof StoredCopySchema>;

function ratingRows(sourceId: number, survey: MastSurvey): (typeof mastRatings.$inferInsert)[] {
  const base = { sourceId, seasonStartYear: survey.season, surveyedOn: survey.surveyed_on, pdfUrl: survey.pdf };
  return [
    ...survey.routes.map((r) => ({ ...base, kind: 'route', name: r.route, ...columns(r) })),
    ...survey.ecoregions.map((r) => ({ ...base, kind: 'ecoregion', name: r.ecoregion, ...columns(r) })),
    { ...base, kind: 'total', name: 'north_georgia', ...columns(survey.north_georgia) },
  ];
}

/** One link per route and land; a land that is both a route's own and inside a region keeps 'own'. */
function insertLinks(
  tx: Tx,
  sourceId: number,
  links: readonly { readonly route: string; readonly landId: number; readonly relation: MastRelation }[],
): void {
  const unique = new Map<string, { route: string; landId: number; relation: MastRelation }>();
  for (const l of links) {
    const key = `${l.route}|${String(l.landId)}`;
    if (!unique.has(key) || l.relation === 'own') unique.set(key, l);
  }
  const rows = [...unique.values()].map((l) => ({
    sourceId,
    route: l.route,
    publicLandId: l.landId,
    relation: l.relation,
  }));
  for (let i = 0; i < rows.length; i += 200)
    tx.insert(mastRouteLands)
      .values(rows.slice(i, i + 200))
      .run();
}

/** The source's row and stored copy, created empty when the source was never stored. */
function sourceRow(tx: Tx): { id: number; copy: StoredCopy } {
  const row = tx
    .select({ id: harvestSources.id, sourceJson: harvestSources.sourceJson })
    .from(harvestSources)
    .where(eq(harvestSources.key, MAST_SOURCE_KEY))
    .get();
  if (row) return { id: row.id, copy: StoredCopySchema.parse(JSON.parse(row.sourceJson)) };
  const copy: StoredCopy = { routes: [], surveys: [] };
  const created = tx
    .insert(harvestSources)
    .values({
      key: MAST_SOURCE.key,
      name: MAST_SOURCE.name,
      url: MAST_SOURCE.url,
      sourceJson: JSON.stringify({ format: MAST_FORMAT, source: MAST_SOURCE, ...copy }),
      importedAt: new Date().toISOString(),
    })
    .returning({ id: harvestSources.id })
    .get();
  return { id: created.id, copy };
}

function saveCopy(tx: Tx, id: number, copy: StoredCopy): void {
  tx.update(harvestSources)
    .set({
      sourceJson: JSON.stringify({ format: MAST_FORMAT, source: MAST_SOURCE, ...copy }),
      importedAt: new Date().toISOString(),
    })
    .where(eq(harvestSources.id, id))
    .run();
}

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

        for (const survey of valid.surveys) tx.insert(mastRatings).values(ratingRows(source.id, survey)).run();
        insertLinks(tx, source.id, links);
      });
    });
  }

  replaceSurvey(survey: MastSurvey): Promise<void> {
    return settle(() => {
      const valid = MastSurveySchema.parse(survey);
      this.db.transaction((tx) => {
        const { id, copy } = sourceRow(tx);
        tx.delete(mastRatings)
          .where(and(eq(mastRatings.sourceId, id), eq(mastRatings.seasonStartYear, valid.season)))
          .run();
        tx.insert(mastRatings).values(ratingRows(id, valid)).run();
        const surveys = [...copy.surveys.filter((s) => s.season !== valid.season), valid].sort(
          (a, b) => a.season - b.season,
        );
        saveCopy(tx, id, { ...copy, surveys });
      });
    });
  }

  replaceRoutes(
    routes: readonly MastRoute[],
    links: readonly { readonly route: string; readonly landId: number; readonly relation: MastRelation }[],
  ): Promise<void> {
    return settle(() => {
      const valid = routes.map((r) => MastRouteSchema.parse(r));
      this.db.transaction((tx) => {
        const { id, copy } = sourceRow(tx);
        tx.delete(mastRouteLands).where(eq(mastRouteLands.sourceId, id)).run();
        insertLinks(tx, id, links);
        saveCopy(tx, id, { ...copy, routes: valid });
      });
    });
  }

  stored(): Promise<{ readonly routes: MastRoute[]; readonly surveys: MastSurvey[] } | null> {
    return settle(() => {
      const row = this.db
        .select({ sourceJson: harvestSources.sourceJson })
        .from(harvestSources)
        .where(eq(harvestSources.key, MAST_SOURCE_KEY))
        .get();
      return row ? StoredCopySchema.parse(JSON.parse(row.sourceJson)) : null;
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

  replaceLandEcoregions(ecoregions: ReadonlyMap<number, LandEcoregion>, fingerprint: string): Promise<void> {
    return settle(() => {
      const rows = [...ecoregions].map(([publicLandId, e]) => ({ publicLandId, l3Code: e.l3, l4Code: e.l4 }));
      const loadedAt = new Date().toISOString();
      this.db.transaction((tx) => {
        tx.delete(landEcoregions).run();
        for (let i = 0; i < rows.length; i += 300)
          tx.insert(landEcoregions)
            .values(rows.slice(i, i + 300))
            .run();
        tx.insert(seedFiles)
          .values({ key: LAND_ECOREGIONS_KEY, sha256: fingerprint, loadedAt })
          .onConflictDoUpdate({ target: seedFiles.key, set: { sha256: fingerprint, loadedAt } })
          .run();
      });
    });
  }

  landEcoregionsFingerprint(): Promise<string | null> {
    return settle(
      () =>
        this.db.select({ sha256: seedFiles.sha256 }).from(seedFiles).where(eq(seedFiles.key, LAND_ECOREGIONS_KEY)).get()
          ?.sha256 ?? null,
    );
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
