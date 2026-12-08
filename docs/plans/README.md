# Plans

Work that is planned but not finished. Finished plans move to [`docs/history/`](../history/README.md); the current
behaviour is always in [DESIGN.md](../../DESIGN.md), [CLAUDE.md](../../CLAUDE.md) and
[API/CLAUDE.md](../../API/CLAUDE.md), never only in a plan.

| Plan                                                                    | Status | Next step                                                                                                            | Mockups |
| ----------------------------------------------------------------------- | ------ | -------------------------------------------------------------------------------------------------------------------- | ------- |
| ["Add to my calendar" on the area page](2026-12-area-ics.md)            | Todo   | Build as `feat/area-ics`                                                                                             | No      |
| [Season calendar as a week of bars](2026-12-calendar-week-bars.md)      | Todo   | Build as `feat/calendar-week-bars`                                                                                   | No      |
| [Animal groups and clustered results](2026-12-animal-groups.md)         | Todo   | Build as `feat/animal-groups`, before the quick filters                                                              | No      |
| [Animal quick filters in the header](2026-12-animal-quick-filters.md)   | Todo   | Build as `feat/animal-quick-filters`, after animal groups                                                            | No      |
| [Specialty and Hunt specifics filters](2026-12-search-filter-groups.md) | Todo   | Answer the open questions in its section 6, then build as `feat/search-filter-groups`                                | No      |
| [Remember the search for signed-in users](2026-12-saved-search.md)      | Todo   | Answer the open questions in its section 9, then build as `feat/saved-search`                                        | No      |
| [AWS deployment](2026-12-aws-deployment.md)                             | Todo   | Answer the open questions in its section 6, then the changes in section 5, one PR each                               | No      |
| [Raw source files in S3](2026-12-source-archive-s3.md)                  | Todo   | After the AWS deployment's Terraform: the archive bucket, seeds written on apply, `seed-sync.yml`                    | No      |
| [Harvest map and export](2026-12-harvest-map-export/README.md)          | Parked | Only if users ask for them                                                                                           | No      |
| [Archery-only areas' deer hunts](2026-12-archery-only-areas.md)         | Todo   | Answer the open question in its section 6, then build as `fix/archery-only-areas` and re-import the booklets locally | No      |
| ["Next 7 days" becomes "Open soon"](2026-12-open-soon.md)               | Todo   | Build as `feat/open-soon`                                                                         | No      |
| [Hide the search filters](2026-12-hide-filters.md)                      | Todo   | Answer the open questions in its section 8, then build as `feat/hide-filters`                     | No      |
| [Booklet listing in hunt details](2026-12-booklet-excerpt.md)           | Todo   | Answer the open question in its section 8, then build as `feat/booklet-excerpt`                   | No      |
| ["Recommended" sort](2026-12-recommended-sort.md)                       | Todo   | Build as `feat/recommended-sort`                                                                  | No      |
| [Feral hogs as a hunt category](2026-12-feral-hogs.md)                  | Todo   | Answer the open questions in its section 9, then build as `feat/feral-hogs`                                          | No      |

## Build order across plans

Decided Dec 5, 2026. Each plan keeps its own steps; this is the order between them.

1. **Admin framework** (admin data-sources plan, step 1): every later source is built on it, with its admin way in.
2. **CWD notice** (county plan 8.1 with admin step 4), right after the framework and before the checker: deer season
   is open until mid-January, so it helps most now.
3. **Checker and badges** (admin step 2).
4. **Turkey** (county steps 3–4 with admin step 7), before the spring season.
5. **Bear and acorns** (county steps 1–2 and 8 with admin steps 6 and 8), before the fall bear season.
6. **Rut**: built ahead of this order at the owner's request (Dec 5, 2026; [history](../history/2026-12-deer-rut/README.md)). Its admin forms (admin step 5) wait for the framework.
   **Harvest around an area** (items 2, 4 and 5 above, plus WMA amenities) was also built ahead of this order at the owner's request (Dec 5, 2026; [history](../history/2026-12-county-harvest/README.md)), from committed seed files; its admin steps wait for the framework.
7. **"Add to my calendar"**, **animal groups** and **animal quick filters**, any time: they need nothing from the
   others. Animal groups come before the quick filters, which use them.
8. **Specialty and Hunt specifics filters**, any time: it needs nothing from the others. If the animal quick filters
   land first, their "start fresh" leaves specialty hunts hidden, which is the intended default.
9. **Remembered search**, any time: it needs nothing from the others. Whichever of the two filter plans lands after
   it adds its new URL keys to the saved-search key table (a compile error until it does).
10. **Calendar week of bars**, any time. If animal groups or the quick filters land first, it reuses their icons file
    and the groups' calendar step applies to its spans (section 2, item 6 of the plan).
11. **Archery-only areas**, any time: an import fix that needs nothing from the others.
12. **"Open soon"**, any time: a small Web-only change. If the remembered search lands first, its saved `when`
    values go through the same schema, so a saved `week` reads as `soon`.
13. **Booklet listing in hunt details**, any time: it needs nothing from the others. Its seed files are generated on
    the owner's workstation, where the booklet PDFs are (its section 6).
14. **"Recommended" sort**, any time. If the animal quick filters land first, it adds `sort` to their entries; if
    after, their build does (section 6 of the plan).
15. **Feral hogs**, any time: it needs nothing from the others. Its migration takes the next free number when built
    (the saved-search and booklet-listing plans both name 0028). If the archery-only fix lands first, hog rows at
    those areas follow it on the next rebuild.

The AWS deployment runs alongside: its app changes (section 5, items 1–7) come first, and the
[S3 source archive](2026-12-source-archive-s3.md) (the admin data-sources plan's step 3, split out when the rest was
built; [history](../history/2026-12-admin-data-sources.md)) waits for its Terraform.

## Status

Every plan's first line after the title says one of:

- **Todo:** agreed, not started.
- **In progress:** a branch or PR exists (name it).
- **Parked:** written down, not planned; pick it up only if asked.
- **Done:** merged. A done plan doesn't stay here.

## When a plan's PR merges

In the same PR (or the next one, if the plan was merged without it):

1. Check that everything still true about the built feature is in `DESIGN.md` and the `CLAUDE.md` files. A plan is
   never the only place a rule lives.
2. Set the plan's status to **Done** with the PR numbers, add the "Historical record" banner (see
   [docs/history](../history/README.md)), and add how the build differed from the plan.
3. `git mv` it to `docs/history/`, with its mockups, and fix links to it.
4. Update this table. A plan that is only partly built is split: the built part goes to history, the rest stays
   here as its own plan.
