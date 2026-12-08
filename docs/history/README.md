# History

Finished plans and decision logs, kept for the reasoning behind choices and how each build differed from its plan.
They are **not** the current rules: those are in [DESIGN.md](../../DESIGN.md), [CLAUDE.md](../../CLAUDE.md) and
[API/CLAUDE.md](../../API/CLAUDE.md). Files here aren't kept up to date; each starts with a "Historical record"
banner saying what it predates.

Plans still to do are in [`docs/plans/`](../plans/README.md).

| Record                                                                    | What                                                                                                                                                                  | Merged                                      |
| ------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| [Season calendar as a week of bars](2026-12-calendar-week-bars.md)        | The calendar's week of bars: spans instead of events, weapon colours, animal icons, and how the build differed                                                        | PR #74 (Dec 2026)                           |
| [Admin updates for every data source](2026-12-admin-data-sources.md)      | The Data sources page: stage, preview, apply, the seed rule, the daily check and badges, and each source's way in (fetch, upload, form), with how each step was built | PRs #50–#57 (Dec 2026)                      |
| [Public land outlines](2026-12-land-outlines.md)                          | Outlines from Georgia DNR and USGS PAD-US, guessed tracts, staff hide and restore, the owner's choices                                                                | PR #49 (Dec 2026)                           |
| [Harvest around an area](2026-12-county-harvest/README.md)                | Plan, mockups and how the build differed: CWD notice, bear and turkey harvest nearby, the county map's harvest layers, DNR facilities and the acorn survey            | PRs #40–#46, #47 (Dec 2026)                 |
| [Deer rut timing](2026-12-deer-rut/README.md)                             | Plan, mockups and how the build differed: the rut filter, card and table lines, area panel and Statewide layer                                                        | PRs #34–#39 (Dec 2026)                      |
| [Friends, friends' marks and hunt invites](2026-12-friends.md)            | Friends, requests, site invites, friend bubbles, mark days and hunt invites, and how the build differed from the plan                                                 | PRs #21, #22, #23 (Dec 2026)                |
| [Interested / Going marks](2026-12-hunt-marks.md)                         | Hunt marks and the account's "Show hunts" choice, and how the build differed from the plan                                                                            | PR #20 (Dec 4, 2026)                        |
| [Consistency cleanup](2026-12-consistency-cleanup.md)                     | Audit after the area and harvest pages, and the refactors that followed                                                                                               | PRs #10, #14, #15, #16 (Dec 4, 2026)        |
| [Season calendar](2026-12-season-calendar/README.md)                      | Plan, mockups and what changed while building the search page's Calendar view                                                                                         | PR #11 (Dec 4, 2026)                        |
| [Area page and harvest results](2026-12-area-and-harvest-pages/README.md) | Plan, mockups and what changed while building `/area/$publicLandId` and `/harvest`                                                                                    | PRs #4, #6 (Dec 4, 2026)                    |
| [Extraction and search API](2026-12-01-extraction.md)                     | Decisions log for the booklet extractor and the first search API                                                                                                      | Dec 1, 2026, before pull requests were used |
