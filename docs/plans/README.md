# Plans

Work that is planned but not finished. Finished plans move to [`docs/history/`](../history/README.md); the current
behaviour is always in [DESIGN.md](../../DESIGN.md), [CLAUDE.md](../../CLAUDE.md) and
[API/CLAUDE.md](../../API/CLAUDE.md), never only in a plan.

| Plan                                                                                           | Status      | Next step                                                                                                                                                                                                                                                                                                                                                                   | Mockups |
| ---------------------------------------------------------------------------------------------- | ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| ["Add to my calendar" on the area page](2026-12-area-ics.md)                                   | Todo        | Build as `feat/area-ics`                                                                                                                                                                                                                                                                                                                                                    | No      |
| [AWS deployment](2026-12-aws-deployment.md)                                                    | Todo        | Answer the open questions in its section 6, then the changes in section 5, one PR each                                                                                                                                                                                                                                                                                      | No      |
| [Admin updates for every data source](2026-12-admin-data-sources.md)                           | Todo        | Build step 1 (framework + WMA summaries)                                                                                                                                                                                                                                                                                                                                    | No      |
| [Harvest around an area (county bear harvest, turkey, deer)](2026-12-county-harvest/README.md) | In progress | Step 7 (CWD notice) `feat/cwd-notice`; step 1 (bear data) `feat/bear-harvest-data`; step 2 (bear Web) `feat/bear-harvest-web`; step 3 (turkey data) `feat/turkey-harvest-data`; step 4 (turkey Web) `feat/turkey-harvest-web`; step 5 (county map layers) `feat/county-harvest-map`; step 9 (WMA amenities) `feat/wma-amenities`; the acorn survey is blocked on its source | Yes     |
| [Harvest map and export](2026-12-harvest-map-export/README.md)                                 | Parked      | Only if users ask for them                                                                                                                                                                                                                                                                                                                                                  | No      |

## Build order across plans

Decided Dec 5, 2026. Each plan keeps its own steps; this is the order between them.

1. **Admin framework** (admin data-sources plan, step 1): every later source is built on it, with its admin way in.
2. **CWD notice** (county plan 8.1 with admin step 4), right after the framework and before the checker: deer season
   is open until mid-January, so it helps most now.
3. **Checker and badges** (admin step 2).
4. **Turkey** (county steps 3–4 with admin step 7), before the spring season.
5. **Bear and acorns** (county steps 1–2 and 8 with admin steps 6 and 8), before the fall bear season.
6. **Rut**: built ahead of this order at the owner's request (Dec 5, 2026; [history](../history/2026-12-deer-rut/README.md)). Its admin forms (admin step 5) wait for the framework.
7. **"Add to my calendar"**, any time: it needs nothing from the others.

The AWS deployment runs alongside: its app changes (section 5, items 1–7) come first, and the admin plan's S3 archive
(admin step 3) waits for its Terraform. Open PRs that feed it: #30 (limits kept in the database), #31 (staff confirm
each sign-in with their app) and #32 (exports POSTed, so locations stay out of URLs).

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
