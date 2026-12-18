/**
 * The Statewide county map's harvest layers ("Bears taken by county", "Gobblers by county"):
 * counties filled by DNR harvest level, with the level's name in the legend and popup, so colour is
 * never the only signal. County-wide figures, private land included (DESIGN.md rule 9). Pure.
 */
import type { LayerProps } from 'react-map-gl/maplibre';
import type { CountyHarvestAnimal, CountyHarvestResponse, HarvestLevel } from '../api/client';
import { LEVEL_COLORS, LEVEL_LABELS, per100Label, perSqMiLabel } from '../nearby/nearby';
import { LABEL_FONT } from './basemaps';
import { NO_ZONE_COLOR, ZONE_FILL_LAYER, ZONE_HIGHLIGHT_LAYER, ZONES_SOURCE } from './zones';

/** The animals with a harvest layer, in "Map shows" order. */
export const HARVEST_MAP_ANIMALS: readonly CountyHarvestAnimal[] = ['Bear', 'Turkey'];

/** The "Map shows" values of the harvest layers (zone layers use their own ids, which are numbers). */
export const HARVEST_MAP_CHOICES: Readonly<Record<CountyHarvestAnimal, string>> = {
  Bear: 'harvest-bear',
  Turkey: 'harvest-turkey',
};

export const HARVEST_MAP_LABELS: Readonly<Record<CountyHarvestAnimal, string>> = {
  Bear: 'Bears taken by county',
  Turkey: 'Gobblers by county',
};

/** The animal of a "Map shows" value, or null when it isn't a harvest layer. */
export function harvestChoiceAnimal(choice: string | null): CountyHarvestAnimal | null {
  if (choice === HARVEST_MAP_CHOICES.Bear) return 'Bear';
  if (choice === HARVEST_MAP_CHOICES.Turkey) return 'Turkey';
  return null;
}

export type CountyHarvestInfo = CountyHarvestResponse['counties'][number];

/** "20.1 bears per 100 sq mi per year" or "0.40 gobblers per sq mi per spring". */
export function rateLabel(unit: CountyHarvestResponse['unit'], rate: number): string {
  return unit === 'bears_per_100_sq_mi' ? per100Label(rate) : perSqMiLabel(rate);
}

/** A legend row: a level, its range in the unit, and how many counties. */
export interface HarvestLegendRow {
  readonly level: HarvestLevel;
  readonly color: string;
  /** "High · 10 or more", "Moderate · 5–10", "Rare · under 1". */
  readonly label: string;
  readonly counties: number;
}

/** Every level, highest first (with its range), then how many counties have it. */
export function harvestLegend(response: CountyHarvestResponse): HarvestLegendRow[] {
  const decimals = response.unit === 'gobblers_per_sq_mi' ? 2 : 0;
  const n = (v: number): string => v.toFixed(decimals);
  return response.levels.map((l, i) => {
    const above = response.levels[i - 1]?.from;
    const range =
      above === undefined ? `${n(l.from)} or more` : l.from === 0 ? `under ${n(above)}` : `${n(l.from)}–${n(above)}`;
    return {
      level: l.level,
      color: LEVEL_COLORS[l.level],
      label: `${LEVEL_LABELS[l.level]} · ${range}`,
      counties: response.counties.filter((c) => c.level === l.level).length,
    };
  });
}

/** The unit as the legend's caption: "Bears per 100 sq mi per year". */
export function unitCaption(unit: CountyHarvestResponse['unit']): string {
  return unit === 'bears_per_100_sq_mi' ? 'Bears per 100 sq mi per year' : 'Gobblers per sq mi per spring';
}

/**
 * County fills by level (grey without figures), county lines, an outline for the `highlighted`
 * counties and names when zoomed in. The fill keeps the zone map's layer id, so the map's hover and
 * click work the same on every layer.
 */
export function harvestMapLayers(counties: readonly CountyHarvestInfo[], highlighted: readonly string[]): LayerProps[] {
  const byLevel = new Map<HarvestLevel, string[]>();
  for (const c of counties) byLevel.set(c.level, [...(byLevel.get(c.level) ?? []), c.county]);
  const color: unknown[] = ['match', ['get', 'name']];
  for (const [level, names] of byLevel) color.push(names, LEVEL_COLORS[level]);
  color.push(NO_ZONE_COLOR);

  return [
    {
      id: ZONE_FILL_LAYER,
      type: 'fill',
      source: ZONES_SOURCE,
      // A match with no cases is invalid, so a map without counties gets a plain value.
      paint: { 'fill-color': (byLevel.size > 0 ? color : NO_ZONE_COLOR) as never, 'fill-opacity': 0.75 },
    },
    {
      id: 'zone-county-lines',
      type: 'line',
      source: ZONES_SOURCE,
      paint: { 'line-color': '#ffffff', 'line-width': 0.6, 'line-opacity': 0.8 },
    },
    {
      id: ZONE_HIGHLIGHT_LAYER,
      type: 'line',
      source: ZONES_SOURCE,
      filter: ['in', ['get', 'name'], ['literal', [...new Set(highlighted)]]],
      paint: { 'line-color': '#1a1b1e', 'line-width': 2.2 },
    },
    {
      id: 'zone-county-names',
      type: 'symbol',
      source: ZONES_SOURCE,
      minzoom: 7,
      layout: { 'text-field': ['get', 'name'], 'text-font': LABEL_FONT, 'text-size': 11 },
      paint: { 'text-color': '#1a1b1e', 'text-halo-color': '#ffffff', 'text-halo-width': 1.2 },
    },
  ];
}
