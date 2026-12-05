# Public land outlines from published GIS data

> **Historical record** (December 2026). It predates any later change to outlines; current rules are in
> [API/CLAUDE.md](../../API/CLAUDE.md) ("Land outlines"), [CLAUDE.md](../../CLAUDE.md) and [DESIGN.md](../../DESIGN.md).

## Why

Public lands were points from `ga-locations-2026.csv`. Outlines existed only when someone ran `import-geometries` or a
staff member uploaded one, so the area map showed a pin and distance search measured to a point. Some points were wrong
(Swallow Creek and Rich Mountain WMAs sat near Rome, Tuckahoe WMA near Macon). The owner asked for the same idea as the
acorn survey's ecoregions: use published GIS boundaries instead of guessing.

## Owner's choices (Dec 5, 2026)

1. **Sources:** Georgia DNR's managed lands layer first, then USGS PAD-US 4.1 for the gaps.
2. **Lands neither source names** (tracts, East/West halves): give every land an outline at first and let staff
   correct it in the admin UI. A tract takes its parent WMA's outline, marked as a guess.
3. **Staff shapes win** over the published outline.
4. **Chattahoochee National Forest East/West of I-75:** the forest outline, split at I-75.

## What the first import found

- 135 of 148 lands got an outline (1.1 MB): Georgia DNR 102 own and 27 parent; PAD-US 4 own and 2 split.
- Without one: the seven VPAs, Perry Dove Field, and WMAs in neither source (Ceylon, Cochrans Creek, Featherfield,
  Gaither, Little River). They keep their point; staff can upload shapes.
- Loose prefix matches pulled in the wrong shapes (a greenway, hatcheries, boat ramps, a state park), so `prefix`
  matches are refused for outlines and the profile names the rest (`outlines.aliases`, `outlines.parents`).
- A name that is a land's parent ("Clarks Hill WMA" for "Clarks Hill WMA – East") is never that land's own outline,
  even when only one half exists.
- Five locations-file points lay more than a mile outside their outline: Tuckahoe (127 mi), Swallow Creek (70 mi),
  Rich Mountain and its Cartecay Tract (61 and 55 mi), River Bend (7.5 mi). The CSV now has a point inside each outline.
  Databases already seeded keep their old points until staff change them in the admin area.
- Ecoregions for the acorn survey now come from the outline when a land has one (134 lands), so a wrong point no
  longer places a land in the wrong region.

## How the build differed from the plan

- The plan named the public field `outline_source`; it is `outlineSource`, like the DTO's other fields.
- Restoring reads the outline from `public_land_outlines` (which keeps the geometry) instead of the seed file, so the
  route needs no file access.
- Removing a staff upload shows the published outline again at once; "Restore" is only for an outline staff hid.
- Clipping uses `@turf/intersect` (already Turf), not `polygon-clipping`.
