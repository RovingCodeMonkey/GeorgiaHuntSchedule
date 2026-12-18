# Plan: Harden API health, audit integrity, logging, CSV export, and CLI parity

Status: **Done** (Dec 18, 2026), as `fix/api-hardening-and-observability` (no database migration).

> Historical record, kept for why these five fixes were made and how the build differed from the plan. The current
> rules are in [API/CLAUDE.md](../../API/CLAUDE.md), [api-auth-and-social.md](../architecture/api-auth-and-social.md)
> (audit log, logging, booklet uploads) and [api-search-and-ranking.md](../architecture/api-search-and-ranking.md)
> (`GET /health`).

## Problem & Goals

Backend code audit on `main` (`9eb7db6`) identified five reliability, observability, and defensive-input gaps that can land independently without schema migrations:

- **Inconsistent audit entity strings (`API/src/domain/stores.ts`, `API/src/infra/db/sqlite/land-change-store.ts`, `Web/src/pages/admin/AuditPage.tsx`):** `AuditEntry` in `stores.ts` types `readonly entity: string` loosely, and `land-change-store.ts` records `entity: 'public_land'`, while every other public-land mutation store (`public-land-store.ts`, `dnr-info-store.ts`, `feral-hog-store.ts`, `land-outline-store.ts`) writes `entity: 'publicLand'`. Because `AuditPage.tsx` (lines 14 and 153) filters and builds item links on `entry.entity === 'publicLand'`, `'public_land'` rows from `land-change-store.ts` are currently missed by both the **Public lands** audit filter and entity links.
- **Static `/health` endpoint (`API/src/http/routes/health.ts`):** Returns `{ status: 'ok', uptimeSeconds, llm }` statically without verifying SQLite readability (`SELECT 1`), allowing HTTP `200` even if the database handle is unusable.
- **Unbounded/unsafe structured logger serialization (`API/src/lib/logger.ts`):** `errorReplacer` extracts only `{ name, message, stack }` on `Error`, dropping nested `error.cause` chains, and lacks `BigInt` or circular-reference guards during `JSON.stringify` logging.
- **Incomplete CSV formula-injection guard (`API/src/services/export.ts`):** `csvSafe` matches `/^[=+\-@\t\r]/`, which misses leading newlines (`\n`) or leading spaces followed by formula prefixes (`" =SUM(...)"` or `"\n=1+1"`).
- **CLI booklet import missing `verifyExtraction` parity (`API/src/cli/extract.ts`, `API/src/services/verify.ts`):** `API/src/http/routes/admin/imports.ts` and `API/src/cli/verify-booklets.ts` both run `verifyExtraction(result)`, whereas `API/src/cli/extract.ts` invokes `importBooklet` without running `verifyExtraction` or enforcing verification blockers.

## Changes to make

Files: `API/src/domain/stores.ts`, `API/src/infra/db/sqlite/land-change-store.ts`, `API/src/http/routes/health.ts`, `API/src/lib/logger.ts`, `API/src/services/export.ts`, `API/src/cli/extract.ts`, `API/test/`

1. **Typed `AuditEntity` union and consistent entity naming (`stores.ts`, `land-change-store.ts`):**
   - Introduce `AuditEntity` in `API/src/domain/stores.ts` covering the valid audited entity names (`'hunt' | 'publicLand' | 'animal' | 'weapon_type' | 'data_load' | 'place_alias' | 'harvest' | ...` derived from actual stores/lookups).
   - Change `land-change-store.ts` audit writes from `'public_land'` to `'publicLand'` so new entries match `public-land-store.ts`, `dnr-info-store.ts`, `feral-hog-store.ts`, `land-outline-store.ts`, and `AuditPage.tsx` (`Public lands` filter & item links at lines 14 and 153).
   - Ensure admin audit readers/UI filters tolerate legacy `'public_land'` rows already stored in existing databases without requiring a migration.
2. **Database-backed `/health` check (coordinating with [`2026-12-aws-deployment.md`](2026-12-aws-deployment.md) section 5 item 1):**
   - Wire a lightweight store/connection ping (`SELECT 1`) in `API/src/http/routes/health.ts` returning HTTP `503` when SQLite is unreachable/unhealthy, while preserving compatibility with `aws-deployment.md`'s planned `version` and `db` fields.
3. **Resilient structured error serialization (`API/src/lib/logger.ts`):**
   - Preserve nested `cause` chains (bounded depth, e.g. 5 levels) in `errorReplacer`.
   - Guard against `BigInt` values and circular object graphs via a `WeakSet` replacer so logging an unexpected error payload can never throw `TypeError`.
4. **Harden `csvSafe` against leading whitespace and newlines (`API/src/services/export.ts`):**
   - Prefix values matching `/^[\s\x00-\x1f]*[=+\-@\t\r]/` (after `String(value)`) with a single quote so spreadsheet importers cannot bypass `csvSafe` via leading spaces, `\n`, `\v`, or control characters.
5. **Run `verifyExtraction` in `API/src/cli/extract.ts`:**
   - Execute `verifyExtraction(result)` after extraction in `cli/extract.ts` matching `admin/imports.ts` and `cli/verify-booklets.ts`, print warnings/blockers clearly, and fail non-zero on verification errors unless `--force` is passed (preserving compatibility for scripted imports).

## Compatibility & coordination

- No SQLite migrations required; preserves existing audit history rows and CSV export columns.
- **Coordinates with [`2026-12-aws-deployment.md`](2026-12-aws-deployment.md) (section 5 item 1):** If `aws-deployment.md`'s `/health` `version` + migration check lands first, extend/reuse that store method rather than adding a duplicate endpoint change.
- **Coordinates with [`2026-12-aws-deployment.md`](2026-12-aws-deployment.md) admin audit assumptions:** Avoid breaking `AuditPage.tsx` entity badge/filter lookups when unifying `'publicLand'`.

## Verification & docs

- Unit tests (`API/test/`):
  - `export.test.ts`: test leading `\n=1+1`, `'  +cmd'`, `'-1+1'`, and `@SUM` payloads alongside normal text/numbers.
  - `logger.test.ts`: test nested `Error(..., { cause })`, circular objects, and `BigInt` fields.
  - `health.test.ts`: test `200` on healthy SQLite and `503` on failing query.
  - `land-change-store.test.ts`: assert `'publicLand'` audit entity consistency.
  - `cli/extract.test.ts`: test verification summary output and `--force` behavior.
- Run `npm run check` and `npm run build`.
- Update `docs/architecture/` (`api-data-sources.md` / `api-domain-features.md` if CLI flags change), move this plan to `docs/history/`, and run `npm run plans`.

## What was built

How the build differed from the plan, item by item:

1. **Audit entity:** `AUDIT_ENTITIES` and `AuditEntity` in `domain/stores.ts` cover the entities the stores really
   write (`hunt`, `publicLand`, `user`, `import`, `booklet`, `data_load`, `place_alias`, `harvest` and the lookup kinds).
   `AuditEntryInput.entity` uses it; `AuditEntry.entity` stays `string`, because old rows can hold anything. Land-change
   flags now write `publicLand`. The old rows are never rewritten, since the log is append-only. The audit store
   reports `public_land` as `publicLand` (`LEGACY_AUDIT_ENTITIES`), and a query by either name finds both spellings.
   So the Web needed no change.
2. **`/health`:** done as the AWS plan's section 5 item 1 describes, so that item is done too. `Stores.health()` runs
   `SELECT 1` and reads the newest `__drizzle_migrations.created_at` in `infra/db/sqlite/health.ts`. The route adds
   `version` (`APP_VERSION`, `"dev"` when unset) and `db`, and answers `503` `{ status: 'error', version, db: { ok:
false } }` when the store rejects. It logs the cause and never sends it.
3. **Logger:** `logLine` (exported for tests) replaces the bare `JSON.stringify`. The cycle guard tracks the objects
   on the path from the root, not a `WeakSet` of everything seen. A `WeakSet` would also mark an object that is
   merely logged twice side by side as circular. Errors keep `code` as well as the `cause` chain (cut after 5
   links). If writing still fails, for example because a `toJSON` throws, the line falls back to time, level,
   message and the reason.
4. **`csvSafe`:** exactly the planned pattern. A value that only starts with a space and has no formula character
   after it stays as it is.
5. **`extract` CLI:** the gate went into `importBooklet` (`services/import-booklet.ts`), its only caller, rather than
   the CLI alone. So any later caller gets the same rule. It returns the verification report, and `summary: null` when
   it refused. The CLI prints the failed checks, still writes the output file for review, stores nothing and exits 1
   unless given `--force`. The tests are at the service level (`test/services/import-booklet.test.ts`, using the
   2025 fixture booklet with one statewide page blanked), because the CLI runs on import.
