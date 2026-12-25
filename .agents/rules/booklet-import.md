---
trigger: glob
description: Booklet parser, LLM gap-filling, verification, and re-import stability rules
globs: 'API/src/parser/**, API/src/config/profiles/**, API/src/config/profile.ts, API/src/infra/llm/**, API/src/infra/pdf/**, API/src/infra/db/sqlite/hunt-store.ts, API/src/services/pipeline.ts, API/src/services/import-booklet.ts, API/src/services/verify.ts, API/src/services/fill-gaps.ts, API/src/services/normalize.ts, API/src/services/state-seasons.ts, API/src/services/booklet.ts, API/src/services/triage.ts, API/test/parser/**, API/test/config/**'
---

@[Booklet](../../.claude/rules/booklet-import.md)
