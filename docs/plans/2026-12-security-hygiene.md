# Plan: what `/health` tells the public

<!-- plan
index: What `/health` tells the public (the last of the security follow-ups)
status: Todo
next: Owner chooses: keep it (the default), or show less and build `chore/health-detail` (Sonnet, medium)
mockups: no
build: none
gemini: none
-->

Status: **Todo** (Dec 24, 2026), waiting for the owner's choice. This was item 6 of the security and housekeeping
follow-ups. The others (items 1 to 5 and 7) are **done**: [record](../history/2026-12-security-hygiene.md). The daily
clean-up (item 4) is in `API/src/services/housekeeping.ts`.

`GET /health` (`API/src/http/routes/health.ts`) is public. It reports the build version, the latest migration time and
the AI provider's name. That is worth little to an attacker, and the
[hardening plan](../history/2026-12-api-hardening-and-observability.md) accepted it.

- **Keep it (the default).** Nothing to build: this plan is done.
- **Show less.** Only `status` and `db.ok` for everyone; the full answer for a request with a header holding a token that
  `deploy.sh` knows. Not by address: from Caddy, a visitor's request comes from a trusted proxy too.
  - The [uptime check](../ops/runbook.md#uptime-check) looks for `"status":"ok"`, and `deploy/deploy.sh` for that and the
    version, so change them together. The token is a new production setting
    ([where to name it](../../AGENTS.md#rules-for-both-workspaces)).
  - Test: a plain request gets the short answer, also with a wrong token; one with the token gets all of it; a database that
    doesn't answer still gives 503. CI's practice deploy covers `deploy.sh`.
