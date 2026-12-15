/**
 * Corps of Engineers projects (`domain/corps.ts`): the stored list (`corps_projects`) and the hunts made
 * from the projects' rules (`hunts.origin = 'corps-rule'`).
 */
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { CorpsProjectSchema, type CorpsProject } from '../../../domain/corps.js';
import type { HogRow, HogSourceHunt } from '../../../domain/feral-hogs.js';
import type { CorpsStore, HogReplaceSummary, StoredCorpsProject } from '../../../domain/stores.js';
import { STATEWIDE_LOCATION_TYPES } from '../../../domain/vocabulary.js';
import type { SqliteDb } from './client.js';
import { sourceRows } from './feral-hog-store.js';
import { chunks, IN_CHUNK, settle } from './lookups.js';
import { replaceRuleHuntsTx } from './rule-hunts.js';
import { animals, corpsProjects, hunts, publicLands, seedFiles } from './schema.js';

const RULE_KEY = 'corps-rule';

export class SqliteCorpsStore implements CorpsStore {
  constructor(private readonly db: SqliteDb) {}

  projects(): Promise<StoredCorpsProject[]> {
    return settle(() =>
      this.db
        .select({ publicLandId: corpsProjects.publicLandId, json: corpsProjects.projectJson })
        .from(corpsProjects)
        .orderBy(asc(corpsProjects.position), asc(corpsProjects.key))
        .all()
        .map((r) => ({ publicLandId: r.publicLandId, project: CorpsProjectSchema.parse(JSON.parse(r.json)) })),
    );
  }

  replace(projects: readonly CorpsProject[]): Promise<{ readonly unknownLands: string[] }> {
    return settle(() =>
      this.db.transaction((tx) => {
        const unknownLands: string[] = [];
        tx.delete(corpsProjects).run();
        projects.forEach((project, position) => {
          const land = tx
            .select({ id: publicLands.id })
            .from(publicLands)
            .where(sql`lower(${publicLands.name}) = ${project.land.toLowerCase()}`)
            .get();
          if (!land) unknownLands.push(project.land);
          tx.insert(corpsProjects)
            .values({
              key: project.key,
              publicLandId: land?.id ?? null,
              projectJson: JSON.stringify(project),
              position,
            })
            .run();
        });
        return { unknownLands };
      }),
    );
  }

  sourceHunts(seasonStartYear: number): Promise<HogSourceHunt[]> {
    return settle(() =>
      sourceRows(
        this.db,
        and(
          eq(hunts.seasonStartYear, seasonStartYear),
          inArray(hunts.locationType, [...STATEWIDE_LOCATION_TYPES]),
          inArray(hunts.origin, ['import', 'manual']),
        ),
        true,
      ),
    );
  }

  listedAnimals(seasonStartYear: number, landIds: readonly number[]): Promise<Map<number, Set<string>>> {
    return settle(() => {
      const out = new Map<number, Set<string>>();
      for (const part of chunks([...new Set(landIds)], IN_CHUNK)) {
        for (const r of this.db
          .selectDistinct({ landId: hunts.publicLandId, animal: animals.name })
          .from(hunts)
          .innerJoin(animals, eq(animals.id, hunts.animalId))
          .where(
            and(
              eq(hunts.seasonStartYear, seasonStartYear),
              inArray(hunts.publicLandId, part),
              inArray(hunts.origin, ['import', 'manual']),
            ),
          )
          .all()) {
          if (r.landId === null) continue;
          const set = out.get(r.landId) ?? new Set<string>();
          set.add(r.animal);
          out.set(r.landId, set);
        }
      }
      return out;
    });
  }

  replaceCorpsHunts(
    seasonStartYear: number,
    landIds: readonly number[] | null,
    rows: readonly HogRow[],
  ): Promise<HogReplaceSummary> {
    return settle(() =>
      this.db.transaction((tx) => replaceRuleHuntsTx(tx, 'corps-rule', seasonStartYear, landIds, rows)),
    );
  }

  ruleVersion(): Promise<string | null> {
    return settle(
      () => this.db.select({ v: seedFiles.sha256 }).from(seedFiles).where(eq(seedFiles.key, RULE_KEY)).get()?.v ?? null,
    );
  }

  setRuleVersion(version: string): Promise<void> {
    return settle(() => {
      const row = { sha256: version, loadedAt: new Date().toISOString() };
      this.db
        .insert(seedFiles)
        .values({ key: RULE_KEY, ...row })
        .onConflictDoUpdate({ target: seedFiles.key, set: row })
        .run();
    });
  }
}
