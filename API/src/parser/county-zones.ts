import type { BookletProfile } from '../config/profile.js';
import type { CountyZone } from '../domain/county-zone.js';
import type { PageText } from '../domain/text.js';
import { readingOrderLines } from './layout.js';
import { splitCounties } from './statewide.js';

/** Lines read after a zone header before giving up on finding the end of its county list. */
const MAX_LIST_LINES = 6;

/**
 * Finds zone definitions given as county lists anywhere in the booklet
 * ("Central Bear Zone" / "Bibb, Bleckley, Houston, and Twiggs Counties.").
 * The last definition of a zone wins (later pages restate earlier ones).
 */
export function parseCountyZones(pages: readonly PageText[], profile: BookletProfile): CountyZone[] {
  const zones = new Map<string, CountyZone>();
  for (const spec of profile.statewide.countyZones) {
    for (const page of pages) {
      const lines = readingOrderLines(page).map((l) => l.text.trim());
      lines.forEach((line, idx) => {
        const header = spec.header.exec(line);
        if (!header) return;
        const parts: string[] = [];
        for (const next of lines.slice(idx + 1, idx + 1 + MAX_LIST_LINES)) {
          if (spec.endText.test(next)) break;
          parts.push(next);
          if (next.endsWith('.')) break;
        }
        const text = parts.join(' ').replace(/([a-z])- (?=[a-z])/g, '$1'); // "all coun-" / "ties north"
        const includesNorth = spec.northText.test(text);
        const counties = splitCounties(text.replace(spec.northText, ' ').replace(/\.$/, ''));
        if (counties.length === 0) return;
        const name = line.replace(spec.header, spec.locationName);
        zones.set(name, { name, animal: spec.animal, counties, includesNorth });
      });
    }
  }
  return [...zones.values()];
}
