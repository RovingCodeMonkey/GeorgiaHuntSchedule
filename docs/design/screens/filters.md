# Filters

Part of the [design brief](../../../DESIGN.md), which holds the product, the design system and the rules a design must keep.

All filters are in the URL, so any search can be bookmarked or shared.

**A signed-in user's last search is remembered** on their account ("Remember my last search", on by default). Opening
the site's bare address (`/hunt/georgia`, with or without `?view=map`; `/` leads there) on any device shows it once the account has loaded: the default search
paints first and is replaced in place (Back doesn't return to the bare address). It is restored once a visit, so the
header title later opens the default search. A link with any filter of its own always opens as written and is never
replaced. What is saved is what the user changed (filters, Clear all, the side switch, a quick filter), a second
after the last change; a link only opened is never saved. The hunt year, the page, the calendar's day and a shared
location are never saved; picked dates that have fully passed come back as the default "Open now". While no public-land season is open
([Between seasons](header-and-layout.md#between-seasons)), Open now, This weekend and Open soon are left out of what comes back, and
**When** without a choice is Any time.

Order: **Animal** and **When** stay open at the top. Under them, one line each: Deer rut (conditional), Distance from
me, Weapon, Location, Location type, Specialty hunts and Hunt specifics. My marks (signed in), Reset all filters and the
map credits stay at the bottom.

- **The line** is the section's name, then what is picked in the accent colour (or a grey default), then a chevron.
  It is at least 44 px tall; a long summary is cut with "…" and never wraps. A screen reader hears the whole line,
  "Deer rut, Peak breeding, collapsed" ([Web/src/search/filterSummary.ts](../../../Web/src/search/filterSummary.ts)).

  | Section          | Nothing picked | Picked, for example                                 |
  | ---------------- | -------------- | --------------------------------------------------- |
  | Deer rut         | Any stage      | Peak breeding, Post-rut                             |
  | Distance from me | Not set        | Within 50 mi; "Any distance" with a location only   |
  | Weapon           | All            | Archery, Firearms                                   |
  | Location         | All            | Ossabaw Island WMA, or "3 picked" for more than one |
  | Location type    | All            | WMA, State Park                                     |
  | Specialty hunts  | Hidden         | "Also quota" or "Only quota, youth"                 |
  | Hunt specifics   | Any            | Buck only, New area                                 |

  Location counts the map's "Show these hunts" picks (an area, a county) too. When the page couldn't find the device
  location, Distance from me reads **Location not found** in the error colour, closed or not.

- **Every section starts closed**, picks or not: the line already says what is picked. The ones the user opens stay
  open on this device (never in the URL or on the account).
- What hides a section still hides it: no rut without Deer or on Statewide, no distance on Statewide, no When on the
  calendar, no Specialty hunts or Hunt specifics when the year has none.

A **quick filter** (header) starts fresh, like "Clear all": it keeps only the view (and the calendar's week and choices), then
sets its animal (Deer, Bear, Feral hog, Turkey) or group (Migratory birds, Small game: clustered, see [Results](results.md)), **Open soon**, the
public-land side and the latest hunt year. Back undoes it. Its button stays pressed while the search is exactly that
animal or group, Open soon, on public land; other filters added since don't unpress it. Its count is the button's
own search, "My marks" included, so a shown button never opens an empty list.

- Location type, Location (one alphabetical list, no type headings), Weapon: multi-selects; a hunt matches _any_
  selected value. "Not Specified" (the booklet names no animal or weapon) is never offered.
- **Animal**: a searchable picker of **groups** (Big game, Small game, Trapping, Migratory birds, from the API's
  profile) above the animals in no group. Each group is a checkbox row, "Small game (all)", above its animals
  (indented); the row shows a dash when some of its animals are picked. An animal in two groups (Fox, Bobcat, Raccoon,
  Opossum are small game and trapping) is ticked wherever it appears. Picking a group row picks the **whole group**
  (`animal_group`, one pill, and its hunts come **clustered**, see [Results](results.md)); unticking one of its animals replaces the group
  with its other animals one by one, which ends the clustering. Picking every animal one by one never becomes the
  group: clustering stays an explicit choice. Searching keeps the group headers. **Feral hog** is among the animals in
  no group; picking it adds the hog hunts DNR's rule makes at lands with hogs (see [Hunt card](results.md)), each with the weapon of
  the season it follows (Turkey Weapons during turkey season, Small Game Weapons during small game seasons).
- **Specialty hunts** (chips, any of them): Quota, Youth, Other specialty, Mobility impaired, Veteran, Hunt & Learn
  ("Other specialty" is the booklet's Specialty tag; its badge on hunts keeps the booklet's word). These hunts are
  **hidden unless picked**. Help line: "Quota, youth and other specialty hunts are hidden unless you pick them." Each
  chip has its icon and colour ([Design system](../../../DESIGN.md#design-system)). Statewide too. An old link's `specification=Quota` opens as an "Also" pick.
  - Once a kind is picked, a two-way switch shows under the chips: **With regular hunts** (the default: "Regular
    hunts, plus the kinds picked.", a hunt shows when it has no specialty tag or any picked one) or **Only these**
    ("Just the kinds picked, no regular hunts.", URL key `specialty_only`). Several kinds mean any of them either way.
  - Active chips: with regular hunts, one per kind, "Also: Quota"; Only these, one chip, "Only: Quota, youth",
    whose removal clears the kinds and goes back to hidden.
  - Removing the last kind drops Only these too, so the next pick starts with the regular hunts. A quick filter and
    Clear all drop both.
- **Hunt specifics** (chips, all of them): Bonus, Antler restricted, Antlerless only, Buck only (these four only while
  Deer is among the animals searched, alone or through Big game), Archery only, Dog hunting. The four deer bag rules
  carry their badges' icon, and their red once picked; unpicked they keep the plain outline. "Hunts must have every
  one picked." With other animals searched too, a deer choice adds "Only deer hunts are shown while a deer choice is
  picked." Removing Deer drops the deer ones; a link with them but no Deer opens without them.
  - Two more chips close the group, each with a sparkle: **New area** and **Expanded area** (Public land only, and
    only when the hunt year has such a land). They aren't booklet tags (URL key `land_change`), but to the hunter
    it is one filter: with the other specifics it is _all of_, between the two it is _either_ ("Hunts must have every
    one picked, but New area and Expanded area find either."). Each also finds lands flagged last season ("Areas
    new or expanded last season count too."). Active chips read "New area" / "Expanded area". "Clear all" and
    switching side drop them.
- **Deer rut** (Public land only, and only while Deer is among the animals searched): chips for Pre-rut, Seeking & chasing, Peak
  breeding, Post-rut and Second rut, each a colour swatch (cream to rust) and its name. A hunt matches when any part
  of its area is in a picked stage on a day it is open within the dates searched. Only deer hunts are shown while a
  stage is picked (the help line says so when other animals are picked too). The help line says stage dates are
  estimates, with "About the rut map" (source, method, stage offsets, "Less certain" counties, every county's peak
  week). Removing Deer, switching side or "Clear all" drops it; a link with `rut` but no Deer opens without it.
- **When**: chips for **Open now** (default), **This weekend**, **Open soon** (the next 14 days), **Any time** and **Pick dates**.
  - Pick dates shows optional Start and End pickers; either may be left empty.
  - "Also show hunts without published dates".
  - Hidden on the Calendar, whose days replace it; the URL keeps it for the other views.
- **Distance from me** (Public land only):
  - "Use my location" (device GPS) and "Set on map" (tap the map), side by side;
  - before there is a location, one help line: "Set your location to see distances and pick how far to look.";
  - then the source ("Using your device location (±12 m)") with **Clear**, and **Within** as chips: Any, 10, 25, 50,
    100, 250 mi;
  - "Include my approximate location when sharing";
  - the browser remembers the location. **Clear** ends that, and so does signing out, or someone else signing in: the sharing
    switch is off again then too. It isn't looked up again until someone taps "Use my location". Someone who never signs in keeps theirs;
  - distances show as "Under 1 mi", then whole miles, because they are measured from a point rounded to about 0.6 miles.
    The dot stays where the hunter is; the radius circle is drawn around the rounded point.

Screenshots:

- phone filters in dark mode: `dark-filters-phone.png`;
- the Specialty hunts section open in the phone filters, the other sections one line each: `specialty-filters-phone.png`;

## Where things live

| Area                               | Files                                                                                                                                  |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Filters                            | `Web/src/components/filters/`                                                                                                          |
| URL state (filters)                | `Web/src/search/schema.ts`                                                                                                             |
| Animal groups, Specialty, clusters | `Web/src/search/animals.ts`, `Web/src/search/specifics.ts`, `Web/src/search/clusters.ts`, `Web/src/components/results/ClusterCard.tsx` |
