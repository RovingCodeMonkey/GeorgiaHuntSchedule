# Plan: Split monolithic stores, schema, and Trips pure-core boundary

> **Historical record.** This plan was carried out on branch `refactor/split-stores-schema` (Dec 2026). Current module
> layout and architecture live in [`docs/architecture/`](../architecture/web-features.md).

Pure internal refactor, no database migration.

## Why

Several core files have grown large enough to cause frequent merge conflicts across stacked PRs and pull unrelated
domain code into every session's context:

- `API/src/domain/stores.ts` is **1,948 LOC** (113 exported types/interfaces) — top-5 churn file.
- `API/src/infra/db/sqlite/schema.ts` is **1,398 LOC** (69 tables) — touched by every migration PR.
- `API/src/infra/db/sqlite/hunt-query.ts` is **1,148 LOC** mixing where/sort/calendar SQL.
- `API/src/infra/db/sqlite/trip-store.ts` is already **999 LOC** _before_ Trips Stages 2 and 3 add check-ins, overdue
  timers, followers, messages, and push tables.
- `API/src/http/routes/hunts.ts` (713 LOC) bundles 14 DTO interfaces and mappers alongside route handlers.
- `Web/src/trips/` mixes pure TS modules (`plan.ts`, `newTrip.ts`, `geo.ts`) with React/Mantine hooks (`useTouch.ts`,
  `useTrips.ts`) and browser helpers (`ics.ts`), drifting from `2026-12-trips/README.md`'s React Native goal.

## Changes

Pure internal refactor — zero runtime, API, or SQLite schema changes.

- **Split `API/src/domain/stores.ts`** → `API/src/domain/stores/{hunts,lands,harvest,social,trips,admin,index}.ts`
  (`index.ts` re-exports `Stores` and existing types for minimal import churn).
- **Split `API/src/infra/db/sqlite/schema.ts`** →
  `API/src/infra/db/sqlite/schema/{hunts,lands,harvest,social,trips,index}.ts` (`index.ts` re-exports all tables for
  Drizzle).
- **Split `API/src/infra/db/sqlite/hunt-query.ts`** into `hunt-query-where.ts`, `hunt-query-sort.ts`, and
  `hunt-query-calendar.ts` to keep upcoming AI season-planner queries isolated.
- **Extract DTOs/mappers** from `API/src/http/routes/hunts.ts` into `API/src/http/dto/hunts.ts`.
- **Prepare Trips for Stage 2/3:** separate `trip-store.ts` plan CRUD from future `trip-events-store.ts` /
  `trip-followers-store.ts` seams, and move pure TS modules into `Web/src/trips/core/` with an ESLint import boundary
  forbidding React, Mantine, TanStack Query, and DOM APIs inside `core/`.

## Compatibility & constraints

- Zero database migration and zero Drizzle schema diff (`drizzle-kit` must emit no changes).
- Preserve all public exports via barrel `index.ts` files so external imports and tests remain unchanged.

## Verification & docs

- Run `npm run check`, `npm run build`, and confirm Drizzle generates no migration diff.
- Verify ESLint rejects importing React/Mantine inside `Web/src/trips/core/`.
- Update `docs/architecture/` file references (and `2026-12-trips/README.md`'s pure-module note); move this plan to
  `docs/history/` on merge and run `npm run plans`.

## How the build differed

- Kept thin NodeNext ESM barrel shims at `API/src/domain/stores.ts` (`export * from './stores/index.js';`) and
  `API/src/infra/db/sqlite/schema.ts` (`export * from './schema/index.js';`) alongside the directory `index.ts` files
  so existing `.js` imports continue working without churn. Updated `API/drizzle.config.ts` to point at
  `./src/infra/db/sqlite/schema/index.ts`.
- Split `API/src/infra/db/sqlite/trip-store.ts` into `trip-state.ts` (state loading, revision bumping, lookup guards)
  and `trip-members.ts` (member lifecycle and item write helpers), leaving `SqliteTripStore` and `moveTripItems` in
  `trip-store.ts`.
- Also moved `Web/src/trips/sun.ts` (alongside `plan.ts`, `newTrip.ts`, and `geo.ts`) into `Web/src/trips/core/` with
  ESLint `no-restricted-imports` and `no-restricted-globals` rules.
- Re-exported `calendarSpanRows`, `calendarDayRows`, `calendarMonthRows`, `calendarRangeRows`, and `countHunts` from
  `API/src/infra/db/sqlite/hunt-query.ts` so `hunt-store.ts` needed zero import edits.
- Re-exported DTO types plus `toLandMapDto` and `toDto` from `API/src/http/routes/hunts.ts`, while updating
  `API/src/http/rpc.ts` and `API/src/http/hunt-cards.ts` to import directly from `./dto/hunts.js`.
