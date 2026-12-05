/**
 * The area page's Deer rut panel: each part of the land as a strip of stage bands on the season
 * timeline's axis (`timeline.ts`), and the stage dates per part. Pure.
 */
import dayjs from 'dayjs';
import { rutStages, type RutStageDates } from '@ga-hunts/api/rut';
import type { HuntDto, LandRut, RutPart } from '../api/client';
import { monthsWindow, positionOf, type TimelineWindow } from './timeline';

export interface RutBand {
  readonly stage: RutStageDates;
  /** Where the stage starts and how wide it is, as fractions of the window (0–1). */
  readonly left: number;
  readonly width: number;
}

export interface RutStrip {
  readonly part: RutPart;
  /** Every stage's dates in the hunt year, in order. */
  readonly stages: readonly RutStageDates[];
  /** The stages that show in the window (clipped to it). */
  readonly bands: readonly RutBand[];
}

/** One strip per part of the land, on the timeline's window. */
export function rutBands(window: TimelineWindow, rut: LandRut, season: number): RutStrip[] {
  return rut.parts.map((part) => {
    const stages = rutStages(part.peak_start, season);
    const bands = stages
      .filter((s) => s.to >= window.start && s.from <= window.end)
      .map((stage) => {
        const left = positionOf(window, stage.from);
        // The band covers its last day too.
        const right = positionOf(window, dayjs(stage.to).add(1, 'day').format('YYYY-MM-DD'));
        return { stage, left, width: Math.max(right - left, 1 / window.days) };
      });
    return { part, stages, bands };
  });
}

/**
 * The rut's own months (phones, where the season timeline isn't shown and Aug–May is too tight):
 * from the month of the earliest pre-rut to the month of the latest second rut.
 */
export function rutMonths(rut: LandRut, season: number): TimelineWindow | null {
  const stages = rut.parts.flatMap((p) => rutStages(p.peak_start, season));
  const from = stages.map((s) => s.from).sort()[0];
  const to = stages
    .map((s) => s.to)
    .sort()
    .at(-1);
  return from === undefined || to === undefined ? null : monthsWindow(from, to);
}

/** The panel shows only at lands with rut data and deer hunts this hunt year. */
export function showsRut(rut: LandRut | null, hunts: readonly Pick<HuntDto, 'animal'>[]): rut is LandRut {
  return rut !== null && rut.parts.length > 0 && hunts.some((h) => h.animal.toLowerCase() === 'deer');
}
