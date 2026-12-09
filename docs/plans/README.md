# Plans

Work that is planned but not finished. Finished plans move to [`docs/history/`](../history/README.md); the current
behaviour is always in [DESIGN.md](../../DESIGN.md), [CLAUDE.md](../../CLAUDE.md) and
[API/CLAUDE.md](../../API/CLAUDE.md), never only in a plan.

| Plan                                                                                   | Status | Next step                                                                                                   | Mockups |
| -------------------------------------------------------------------------------------- | ------ | ----------------------------------------------------------------------------------------------------------- | ------- |
| [Get into the admin area (MFA set-up)](2026-12-admin-mfa-login.md)                     | Todo   | Do its section 2 on your machine, then build `fix/admin-mfa-setup` (section 3), then `feat/admin-dev-login` | No      |
| ["Add to my calendar" on the area page](2026-12-area-ics.md)                           | Todo   | Build as `feat/area-ics`                                                                                    | No      |
| [Remember the search for signed-in users](2026-12-saved-search.md)                     | Todo   | Answer the open questions in its section 9, then build as `feat/saved-search`                               | No      |
| [AWS deployment](2026-12-aws-deployment.md)                                            | Todo   | Answer the open questions in its section 6, then the changes in section 5, one PR each                      | No      |
| [Raw source files in S3](2026-12-source-archive-s3.md)                                 | Todo   | After the AWS deployment's Terraform: the archive bucket, seeds written on apply, `seed-sync.yml`           | No      |
| [Harvest map and export](2026-12-harvest-map-export/README.md)                         | Parked | Only if users ask for them                                                                                  | No      |
| [Hide the search filters](2026-12-hide-filters.md)                                     | Todo   | Answer the open questions in its section 8, then build as `feat/hide-filters`                               | No      |
| [Booklet listing in hunt details](2026-12-booklet-excerpt.md)                          | Todo   | Answer the open question in its section 8, then build as `feat/booklet-excerpt`                             | No      |
| [New and expanded public land](2026-12-new-expanded-areas.md)                          | Todo   | Answer the open questions in its section 10, then build as `feat/new-expanded-areas`                        | No      |
| [The calendar as a hunt planner](2026-12-calendar-planner/README.md)                   | Todo   | Build as `feat/calendar-monday-areas-back`, then `feat/mark-day-ranges`, then `feat/calendar-my-hunts`      | Yes     |
| [Area maps for every place, and Corps lands](2026-12-area-outlines-and-corps-lands.md) | Todo   | Answer the open questions in its section 10, then build `fix/hunt-land-links` first                         | No      |
| [Name labels on the map's area shapes](2026-12-area-labels.md)                         | Todo   | Answer the open questions in its section 9, then build as `feat/area-labels`                                | No      |
| [Weapon colours for colour-blind hunters](2026-12-weapon-colours.md)                   | Todo   | Answer the open questions in its section 6, then build as `fix/weapon-colours`                              | No      |
| [Drop `locationGroups` from the filter options](2026-12-drop-location-groups.md) | Todo   | After `feat/location-alphabetical` is deployed, build as `chore/drop-location-groups`                                | No      |
| [Friends e2e test runs out of time](2026-12-friends-e2e-timeout.md)              | Todo   | Read a failed run's trace, then build as `fix/friends-e2e-timeout`                                                   | No      |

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
7. **"Add to my calendar"**, **animal groups with the Specialty filters** (done,
   [history](../history/2026-12-animal-and-specialty-filters.md)) and **animal quick filters** (done,
   [history](../history/2026-12-animal-quick-filters.md)), any time: they need nothing from the others. The quick
   filters came after animal groups, which they use; their "start fresh" leaves specialty hunts hidden, which is the
   intended default.
8. **Remembered search**, any time: it needs nothing from the others. Whichever of the two filter plans lands after
   it adds its new URL keys to the saved-search key table (a compile error until it does).
9. **Calendar week of bars**: built ([history](../history/2026-12-calendar-week-bars.md)). It created the icons file the
   quick filters reuse; the animal groups' calendar step was applied to its spans.
10. **Archery-only areas**: built ([history](../history/2026-12-archery-only-areas.md)), with the four hunt years'
    seeds re-made.
11. **"Open soon"**: built ([history](../history/2026-12-open-soon.md)). The remembered search's saved `when` values
    go through the same schema, so a saved `week` reads as `soon`.
12. **Booklet listing in hunt details**, any time: it needs nothing from the others. Its seed files are generated on
    the owner's workstation, where the booklet PDFs are (its section 6).
13. **"Recommended" sort**: built ([history](../history/2026-12-recommended-sort.md)), with migration `0028`. The animal
    quick filters need nothing for it: their reset drops `sort`, so Deer, Bear and Turkey open on Recommended.
14. **Feral hogs**: built ([history](../history/2026-12-feral-hogs.md)), with migration `0029`. Hog rows at the
    archery-only areas follow that fix on the next rebuild (`HOG_RULE_VERSION` unchanged: the rule itself didn't
    change). The saved-search and booklet-listing plans' migrations take the next free number (0030 on).
15. **Ports per worktree**: built ([history](../history/2026-12-worktree-ports.md)). Every later build in a worktree
    runs on its own ports and stops its servers with `npm run stop`.
16. **New and expanded public land**, after the admin framework (built) and the Recommended sort (built), which it
    extends. Its acres re-extraction (step 2) runs on the owner's workstation; do it in the same pass as the booklet
    listing's seeds if that is still open.
17. **The calendar as a hunt planner**, any time, in its three PRs' order. Its day-ranges migration takes the next
    free number (0030 unless the saved-search or booklet-listing plan lands first). The saved-search plan adds its URL
    keys `cal`, `period` and `mine` if it lands after PR C.
18. **Get into the admin area (MFA set-up)**, first: every admin-area plan needs the owner to be able to sign in and
    test. It needs nothing from the others and adds no migration.
19. **Area maps for every place, and Corps lands**: its link fix (step 1) any time, ideally before the new and
    expanded land build, so that plan's first-year detection sees the corrected links. The Corps step's migration
    takes the next free number.
20. **Name labels on the map's area shapes**, any time: it needs nothing from the others. Outlines that the "fill in
    missing area maps" work adds get labels whichever lands first.
21. **Weapon colours for colour-blind hunters**, any time, best before the planner's PR C: My hunts' outlined
    Interested bars carry their weapon only in a thin edge, so the colours must already be apart. It also updates the
    planner's mockups.

The AWS deployment runs alongside: its app changes (section 5, items 1–7) come first, and the
[S3 source archive](2026-12-source-archive-s3.md) (the admin data-sources plan's step 3, split out when the rest was
built; [history](../history/2026-12-admin-data-sources.md)) waits for its Terraform.

## Status

Every plan's first line after the title says one of:

- **Todo:** agreed, not started.
- **In progress:** a branch or PR exists (name it).
- **Parked:** written down, not planned; pick it up only if asked.
- **Done:** merged. A done plan doesn't stay here.

## Work left for later

Anything a change knowingly leaves undone (a follow-up, a clean-up, a field or path left unused, a step split off) gets
a plan here **in the same PR**, never only a line in the PR description or a chat reply:

1. Write `docs/plans/YYYY-MM-<slug>.md`: status **Todo**, where it came from (the branch or PR), why, what to change
   (files), compatibility concerns, and how to test it. A few lines is enough for a small follow-up.
2. Add it to the table above with its next step.
3. Link the plan from the PR description's follow-ups.

A plan that is only partly built follows the same rule (see step 4 below).

## When a plan's PR merges

In the same PR (or the next one, if the plan was merged without it):

1. Check that everything still true about the built feature is in `DESIGN.md` and the `CLAUDE.md` files. A plan is
   never the only place a rule lives.
2. Set the plan's status to **Done** with the PR numbers, add the "Historical record" banner (see
   [docs/history](../history/README.md)), and add how the build differed from the plan.
3. `git mv` it to `docs/history/`, with its mockups, and fix links to it.
4. Update this table. A plan that is only partly built is split: the built part goes to history, the rest stays
   here as its own plan.
