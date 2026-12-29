# Plan: a saved hunt or land never moves the next person's page

<!-- plan
index: Staff's hunt and land pages stay put when someone else signed in during a save
status: Todo
next: Build as `fix/staff-forms-page-user` (no migration)
mockups: no
build: Opus, medium
gemini: Orchestrator (Neon)
-->

Status: **Todo** (Dec 29, 2026). Left over from the security review of PR 286 (`fix/bear-upload-thread`), which fixed the same thing on
every data source page. Priority **low**: the requests take a moment, and the server checks what each person may see.

## Why

Staff save something and sign out in another tab before the answer is in; someone else signs in. The answer then takes the new person's
page to the last person's hunt or land, and says "Hunt added" as if they had done it.

## What to change

In `Web/src/pages/admin/`, as `UploadForm` in `data/SourcePage.tsx` does it: `const stillTheirs = samePageUser();` before the request,
and `if (!stillTheirs()) return;` before anything is put on the page.

- `hunts/HuntEditPage.tsx`: adding, deleting, and the other saves.
- `lands/PublicLandEditPage.tsx`: adding, deleting, and the other saves.
- Look through the rest of `Web/src/pages/admin/` for a `saved(…)` or a `navigate(…)` after a request.

## Compatibility

Nothing changes in the API or for one person alone.

## Tests

One table of cases like "a preview that is ready once someone else has signed in here" in `Web/test/app/admin-data.test.tsx`: the address
stays, and no "added" or "deleted" message shows.
