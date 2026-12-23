# Harvest results (`/hunt/georgia/harvest`)

Part of the [design brief](../../../DESIGN.md), which holds the product, the design system and the rules a design must keep.

Georgia DNR's check-in results themselves, one row per statistic, season by season since 2019, as reported (rule 9).
Screenshots: `harvest-phone.png`, `harvest-desktop.png`.

- **Header:** the year picker becomes **Harvest season** (latest with results by default); no view toggle.
- **Getting there:** the switch's **Harvest** carries Animal (Deer or Bear), Weapon and the map's public land. It opens
  the season before the hunt year (2026 hunts → 2025 results), because a hunt year's results come after it. Public land
  or Statewide leads back with the same filters (Statewide drops the areas).
- **Filters** (sidebar on desktop, drawer elsewhere): **Animal** Deer | Bear (default Deer; switching clears the
  others), **Weapon**, **Area** (public lands, plus places without one by name), **Hunt type** (Youth, Bonus,
  Specialty, Hunt & Learn, Mobility-Impaired; a row must have all picked), and **Compare with** another season.
- **Source note** above the results: DNR's WMA Hunt Summaries; hunters are check-ins (one person in three hunts counts
  three times); success is harvest ÷ hunters, so it passes 100% on bonus hunts.
- **Summary line** "455 results in 2025–2026", then four **tiles** over every matching row: Hunter check-ins, Deer (or
  Bears) harvested with bucks · does, Success (all harvest ÷ all check-ins), Areas.
  - **Compare:** the changes (▲/▼ %, success in points) count only the areas both seasons report, and say so ("Changes
    compare the same N areas in 2024–25"). About one area in ten joins or leaves the data each season, so raw totals
    would partly measure coverage.
- **Sort:** best success (default), most hunters, most harvested, area A–Z, dates. Desktop table headers sort (numbers
  highest first on the first click); phones get a Sort select beside a Deer | Bear control. Rows nobody checked in sort
  last on success, "Whole season" rows last on dates.
- **Desktop table:** Area (with type badge and a place link, below), Hunt (weapon · tags, DNR's own label dimmed
  under it), Dates ("Whole season" when DNR reports the weapon's season as one), Hunters, Bucks, Does, Total, Success
  (with a small bar; "—" when nobody checked in). Bears: Hunters, Bears, Success (DNR doesn't split them by sex).
- **Card:** the same figures in one line: "38 hunters · 60 deer (21 bucks, 39 does)" and success.
- **Place link:** a public land's row links to its **Area page**, on the Harvest tab (and Bear, for bear rows). A
  place without a public land gets **"Hunts here this year"**: the search filtered to that place and animal, any
  dates.
- **"Not in our booklet"** (dimmed) marks a row that matches none of our hunts, in seasons we have a booklet for.
- **Empty states:** a season DNR hasn't published ("No results for 2026–2027 yet", with a button to the latest); a
  season without bear figures (2019 and 2020: "No bear figures for 2019–2020"); no rows matching the filters.
- Not yet: a map coloured by success, and export.

## Where things live

| Area                 | Files                                                                                                               |
| -------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Harvest results page | `Web/src/pages/HarvestPage.tsx`, `Web/src/components/harvest/`, `Web/src/harvest/` (URL state, rows, labels, links) |
