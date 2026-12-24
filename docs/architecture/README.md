# Architecture

How each feature is built. Pick the sections a task touches from this table and read those, not whole files: `grep -n '^## ' <file>`
gives their line numbers. The rules to keep are in [AGENTS.md](../../AGENTS.md), [API/AGENTS.md](../../API/AGENTS.md),
[Web/AGENTS.md](../../Web/AGENTS.md) and [`.claude/rules/`](../../AGENTS.md#rules-by-path); what the user sees is in
[docs/design/screens](../design/screens).

| File                                                | Size  | Sections                                                                                                                                                                                                                                                            |
| --------------------------------------------------- | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Web features](web-features.md)                     | 51 KB | Public Search & URL Mapping · Harvest results & Area pages · Season calendar, My hunts & Availability · Domain Panels & Badges · Hunt Marks & Friends · Maps, Basemaps & Navigation Chrome · Offline Field Mode & PWA · Auth Client & Admin UI · Feature Test Setup |
| [API search and ranking](api-search-and-ranking.md) | 36 KB | Spatial search · Search API semantics · Public endpoints · Server cache · Pages for search engines · Exports · Harvest history                                                                                                                                      |
| [API data sources](api-data-sources.md)             | 33 KB | Data sources framework · Deer rut · County notices · Harvest statistics and seeded harvest · Harvest around an area · DNR property info · Acorn survey and Ecoregions · Trophy antlers and the Deer Registry                                                        |
| [API auth and social](api-auth-and-social.md)       | 16 KB | Auth and permissions · Account data · Friends · Trips · Hunt invites                                                                                                                                                                                                |
| [API domain features](api-domain-features.md)       | 22 KB | Land links · Public lands · One public land · Land outlines · Feral hogs · Corps of Engineers lakes and hunting areas · New and expanded land · Booklet excerpts · Zone maps                                                                                        |
| [Trips](trips.md)                                   | 33 KB | Rules · Check-ins · Someone misses their time · Tables · Routes · Web · Tests                                                                                                                                                                                       |
| [API commands](api-commands.md)                     | 4 KB  | One list of commands                                                                                                                                                                                                                                                |
| [Local development](local-development.md)           | 9 KB  | A new worktree · Guards · Local checks · What CI runs · Dependencies · Ports and servers                                                                                                                                                                            |
| [Claude Code sessions](claude-code-sessions.md)     | 5 KB  | Running a session · Working through the plans with a lead session                                                                                                                                                                                                   |

A new section, a renamed one or a new file is added here in the same PR (`scripts/agent-docs.test.mjs` checks it, and that no line in
these files is over 800 characters).
