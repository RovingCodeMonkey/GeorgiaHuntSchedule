/**
 * The Statewide side's county map: every county outline plus a hunt year's layers (deer zones,
 * bear zones, county-list hunts), and the bear zones' county lists for `extract-zones`.
 */
import type { BookletProfile } from '../config/profile.js';
import { countyKey, withCountiesNorth, type CountyOutlines } from '../domain/county-graph.js';
import type { CountyZone } from '../domain/county-zone.js';
import type { CountyList } from '../domain/stores.js';
import type { MapLayer, Zone, ZoneMapKind, ZoneMapResponse, ZoneMapSeed } from '../domain/zone-map.js';

/** The zone map layers of a profile, in map order: the colour map, then the county-list zones. */
export function zoneMapKinds(profile: BookletProfile): ZoneMapKind[] {
  const { zoneMap, countyZones } = profile.statewide;
  return [zoneMap.map, ...countyZones.map((z) => ({ id: z.map.id, label: z.map.label }))];
}

/** A zone map layer and that year's zones, if any. */
export interface ZoneMapLayerSource {
  readonly kind: ZoneMapKind;
  readonly seed: ZoneMapSeed | undefined;
}

export function zoneMapResponse(
  seasonStartYear: number,
  outlines: CountyOutlines,
  zoneMaps: readonly ZoneMapLayerSource[],
  countyLists: readonly CountyList[],
  countyListColor: string,
): ZoneMapResponse {
  const census = new Map(outlines.features.map((f) => [countyKey(f.properties.name), f.properties.name]));
  const known = (names: readonly string[]): string[] =>
    names.flatMap((n) => census.get(countyKey(n)) ?? []).sort((a, b) => a.localeCompare(b));

  const layers: MapLayer[] = [];
  for (const { kind, seed } of zoneMaps) {
    const areas = (seed?.zones ?? []).map((z) => ({ ...z, counties: known(z.counties) }));
    if (areas.length > 0) layers.push({ id: kind.id, label: kind.label, kind: 'zones', areas });
  }
  for (const list of countyLists) {
    const counties = known(list.counties);
    if (counties.length === 0) continue;
    layers.push({
      id: `county-list:${list.locationName}`,
      label: list.locationName,
      kind: 'counties',
      areas: [{ name: list.locationName, color: countyListColor, locationName: list.locationName, counties }],
    });
  }
  return {
    seasonStartYear,
    layers,
    counties: {
      type: 'FeatureCollection',
      features: outlines.features.map((f) => ({
        type: 'Feature',
        properties: { name: f.properties.name },
        geometry: f.geometry,
      })),
    },
  };
}

export interface CountyZoneMap {
  readonly kind: ZoneMapKind;
  readonly zones: Zone[];
  /** Reasons not to trust the result (nothing should be written while there are any). */
  readonly problems: string[];
}

/**
 * Zones defined by county lists in the booklet (bear zones, from `parseCountyZones`), as map
 * layers: county names checked against the outlines, "and all counties north" expanded.
 */
export function countyZoneMaps(
  parsed: readonly CountyZone[],
  specs: BookletProfile['statewide']['countyZones'],
  outlines: CountyOutlines,
): CountyZoneMap[] {
  const total = outlines.features.length;
  return specs.map((spec) => {
    const problems: string[] = [];
    const zones: Zone[] = [];
    const ofAnimal = parsed.filter((z) => z.animal === spec.animal);
    for (const zone of ofAnimal) {
      if (!(zone.name in spec.map.areas)) problems.push(`${zone.name} has no name or colour in the profile`);
    }
    for (const [locationName, area] of Object.entries(spec.map.areas)) {
      const zone = ofAnimal.find((z) => z.name === locationName);
      if (!zone) {
        problems.push(`${locationName} not found in the booklet`);
        continue;
      }
      const { counties, unknown } = zone.includesNorth
        ? withCountiesNorth(zone.counties, outlines)
        : named(zone.counties, outlines);
      if (unknown.length) problems.push(`${locationName}: not counties: ${unknown.join(', ')}`);
      if (zone.includesNorth && counties.length > total / 2) {
        problems.push(`${locationName}: "all counties north" reached ${String(counties.length)} counties`);
      }
      zones.push({ name: area.name, color: area.color, locationName, counties });
    }
    const seen = new Map<string, string>();
    for (const zone of zones) {
      for (const county of zone.counties) {
        const other = seen.get(county);
        if (other !== undefined) problems.push(`${county} is in both ${other} and ${zone.name}`);
        seen.set(county, zone.name);
      }
    }
    return { kind: { id: spec.map.id, label: spec.map.label }, zones, problems };
  });
}

function named(listed: readonly string[], outlines: CountyOutlines): { counties: string[]; unknown: string[] } {
  const byKey = new Map(outlines.features.map((f) => [countyKey(f.properties.name), f.properties.name]));
  const counties: string[] = [];
  const unknown: string[] = [];
  for (const name of listed) {
    const census = byKey.get(countyKey(name));
    if (census === undefined) unknown.push(name);
    else counties.push(census);
  }
  return { counties: [...new Set(counties)].sort((a, b) => a.localeCompare(b)), unknown };
}
