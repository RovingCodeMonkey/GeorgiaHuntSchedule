# Plan: read an archived source file again

<!-- plan
index: Read an archived source file again after a parser fix
status: Parked
next: Only when a parser fix needs an old file that DNR no longer offers
mockups: no
build: later: Opus, medium
gemini: later: Orchestrator (Neon)
-->

Status: **Parked** (Dec 24, 2026). The optional step 5 of [raw source files in S3](../history/2026-12-source-archive-s3.md), left out
when the rest was built.

## Why

Every load's raw file is kept in the source archive. After a parser is fixed, reading that file again would correct an old season
without asking DNR. Today staff can do the same by hand: download the file from the load on its source page and upload it again, or
fetch the season again. So this only saves time once many seasons are affected.

## What to change

`npm run data:reparse -- --source=bear --season=2025` (`API/src/cli/`): takes the applied load's archived file
(`createSourceArchive(config)`), parses it with the source's adapter, and stages the result like an upload. It never applies anything.
Sources whose archived file is already the parsed rows (ArcGIS fetches) have nothing to gain and are refused with that reason.

## Compatibility

No migration, and no new route. The command goes into [API commands](../architecture/api-commands.md).

## Tests

A load staged from an archived file equals the same file uploaded; a missing file and a source without a parser say so.
