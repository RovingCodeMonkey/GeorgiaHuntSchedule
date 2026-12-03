/**
 * A season zone defined by county lists in the booklet prose
 * ("Northern Bear Zone: Carroll, Fulton, … Hart and all counties north.").
 */
export interface CountyZone {
  /** Location name of the statewide season rows for this zone ("Northern Zone (Bear)"). */
  readonly name: string;
  readonly animal: string;
  readonly counties: readonly string[];
  /** The listed counties are the zone's southern edge: every county north of them is in too. */
  readonly includesNorth: boolean;
}
