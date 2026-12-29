---
trigger: glob
description: Deny-by-default rules for sign-in, MCP, Trips, uploads, rate limits and what a device keeps
globs: 'API/src/app.ts, API/src/http/mcp/**, API/src/http/middleware/**, API/src/infra/auth/**, API/src/services/trips/**, API/src/http/routes/trips.ts, API/src/http/routes/trip-followers.ts, API/src/http/routes/follow.ts, API/src/http/routes/nearby.ts, API/src/http/routes/home-shortcut.ts, API/src/domain/photos.ts, API/src/infra/db/sqlite/nearby-store.ts, API/src/infra/db/sqlite/trip-photos.ts, API/src/infra/db/sqlite/trip-messages.ts, API/src/infra/db/sqlite/trip-report-store.ts, Web/src/sw/**, Web/src/trips/**, Web/src/components/layout/AccountMenu.tsx, Web/src/marks/useMarks.ts, Web/src/api/client.ts, Web/src/api/pageUser.ts'
---

@[Security boundaries](../../.claude/rules/security-boundaries.md)
