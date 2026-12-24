import { scoreText, type AntlerKind, type HuntAntlers } from '../domain/antlers.js';
import type { ExportColumnKey, HuntExportJob } from '../domain/hunt-export.js';
import { rutStages, type LandRut } from '../domain/rut.js';
import type { StoredHunt } from '../domain/stores.js';
import { toCsv, toXlsx, type ExtraColumn } from './export.js';

/** Whole miles as on the site (0 where it says "Under 1 mi"): the search point is rounded, so more would claim too much. */
const DISTANCE_COLUMN: ExtraColumn<StoredHunt> = {
  header: 'Distance (mi)',
  value: ({ distanceMiles: miles }) => (miles === null ? null : miles < 1 ? 0 : Math.round(miles)),
  width: 12,
};

/** A rate (0–1) as a percentage with one decimal. */
const percent = (rate: number | null | undefined): number | null =>
  rate === null || rate === undefined ? null : Math.round(rate * 1000) / 10;

const HISTORY_COLUMNS: readonly ExtraColumn<StoredHunt>[] = [
  { header: 'Last season', value: (h) => h.harvest?.lastSeason ?? null, width: 11 },
  { header: 'Last hunters', value: (h) => h.harvest?.lastHunters ?? null, width: 11 },
  { header: 'Last harvest', value: (h) => h.harvest?.lastHarvest ?? null, width: 11 },
  { header: 'Last success %', value: (h) => percent(h.harvest?.lastSuccess), width: 13 },
  { header: 'Avg success %', value: (h) => percent(h.harvest?.avgSuccess), width: 13 },
  { header: 'Avg seasons', value: (h) => h.harvest?.avgSeasons ?? null, width: 11 },
];

const ANTLER_KIND_LABELS: Readonly<Record<AntlerKind, string>> = {
  scored: 'Scored buck',
  parent: "Estimate (parent area's buck)",
  estimate: 'Estimate',
};

/** "162 4/8 non-typical". */
const scoreLabel = (v: { score_eighths: number; non_typical: boolean }): string =>
  `${scoreText(v.score_eighths)}${v.non_typical ? ' non-typical' : ''}`;

/** The export's trophy columns, empty for hunts without a figure. */
function antlerColumns(antlers: ReadonlyMap<number, HuntAntlers>): ExtraColumn<StoredHunt>[] {
  return [
    {
      header: 'Best buck (inches)',
      value: (h) => {
        const a = antlers.get(h.id);
        return a ? scoreLabel(a) : null;
      },
      width: 22,
    },
    {
      header: 'Best buck type',
      value: (h) => {
        const a = antlers.get(h.id);
        return a ? ANTLER_KIND_LABELS[a.kind] : null;
      },
      width: 28,
    },
    {
      header: 'County record (county-wide)',
      value: (h) => {
        const county = antlers.get(h.id)?.county;
        return county ? `${county.county}: ${scoreLabel(county)}` : null;
      },
      width: 30,
    },
    { header: 'Buck success %', value: (h) => percent(h.harvest?.buckAvgSuccess), width: 14 },
  ];
}

/** "2026-10-27 to 2026-11-09 (Jasper, Putnam); 2026-12-22 to 2027-01-04 (Decatur), less certain". */
function peakRutLabel(rut: LandRut, season: number): string {
  return rut.parts
    .flatMap((part) => {
      const note = `(${part.counties.join(', ')})${part.low_sample ? ', less certain' : ''}`;
      return rutStages(part.peak_start, season)
        .filter((stage) => stage.key === 'peak')
        .map(({ from, to }) => `${from} to ${to} ${note}`);
    })
    .join('; ');
}

function columnsFor(key: ExportColumnKey, job: HuntExportJob): readonly ExtraColumn<StoredHunt>[] {
  switch (key) {
    case 'distance':
      return [DISTANCE_COLUMN];
    case 'history':
      return HISTORY_COLUMNS;
    case 'antlers':
      return antlerColumns(job.antlers);
    case 'rut':
      return [
        {
          header: 'Peak rut (est.)',
          value: (h) => {
            const rut = job.ruts.get(h.id);
            return rut ? peakRutLabel(rut, h.seasonStartYear) : null;
          },
          width: 40,
        },
      ];
    case 'notices':
      return [{ header: 'Notices', value: (h) => job.notices.get(h.id)?.join('; ') ?? null, width: 40 }];
    case 'area-page':
      return [
        {
          header: 'Area page',
          value: (h) => (h.publicLandId === null ? null : (job.areaPages.get(h.publicLandId) ?? null)),
          width: 50,
        },
      ];
  }
}

/**
 * The file for a hunt download. CPU-heavy (seconds for a whole season as Excel): the server runs it in a
 * worker thread (`infra/workers/export-pool.ts`), never in a request handler.
 */
export async function buildHuntExport(job: HuntExportJob): Promise<Uint8Array<ArrayBuffer>> {
  const extras = job.columns.flatMap((key) => columnsFor(key, job));
  const file =
    job.format === 'csv' ? await toCsv(job.hunts, extras) : await toXlsx(job.hunts, 'Hunting Seasons', [], extras);
  // A copy with its own memory, which a worker can hand over instead of copying again.
  return new Uint8Array(file);
}
