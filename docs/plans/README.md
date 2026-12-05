# Plans

Work that is planned but not finished. Finished plans move to [`docs/history/`](../history/README.md); the current
behaviour is always in [DESIGN.md](../../DESIGN.md), [CLAUDE.md](../../CLAUDE.md) and
[API/CLAUDE.md](../../API/CLAUDE.md), never only in a plan.

| Plan                                                                                           | Status | Next step                                                                              | Mockups |
| ---------------------------------------------------------------------------------------------- | ------ | -------------------------------------------------------------------------------------- | ------- |
| ["Add to my calendar" on the area page](2026-12-area-ics.md)                                   | Todo   | Build as `feat/area-ics`                                                               | No      |
| [AWS deployment](2026-12-aws-deployment.md)                                                    | Todo   | Answer the open questions in its section 6, then the changes in section 5, one PR each | No      |
| [Admin updates for every data source](2026-12-admin-data-sources.md)                           | Todo   | Build step 1 (framework + WMA summaries)                                               | No      |
| [Deer rut timing for public land](2026-12-deer-rut/README.md)                                  | Todo   | Mark the low-sample counties from the DNR PDF, then build step 1                       | Yes     |
| [Harvest around an area (county bear harvest, turkey, deer)](2026-12-county-harvest/README.md) | Todo   | Build step 1 (bear data)                                                               | Yes     |
| [Harvest map and export](2026-12-harvest-map-export/README.md)                                 | Parked | Only if users ask for them                                                             | No      |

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
