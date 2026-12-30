# Plan: a saved hunt or land never moves the next person's page

Status: **Done** (Dec 29, 2026), built as `fix/staff-forms-page-user`. Left over from the security review of PR 286
(`fix/bear-upload-thread`), which fixed the same thing on every data source page. Priority **low**: the requests take a moment, and the
server checks what each person may see.

> Historical record, kept for the reasoning. The current rules are in
> [Whose page it is](../architecture/api-auth-and-social.md#whose-page-it-is-apisrcdomainpage-userts-websrcapipageuserts).

## How the build differed from the plan

- **Asked after the page has refreshed, not before.** A save reads the page's lists again before it says "Hunt added" and opens the
  hunt. That takes as long as the save itself, and someone else can sign in meanwhile. The data source pages asked too early as well.
- **Every staff page that says something was saved** needed it: also lookup lists, users and invitations, reports, land flags, amenities,
  antlers, feral hogs, place spellings, and applying or discarding a load.
- **The tests** are in `Web/test/app/admin-page-user.test.tsx`, as hunts and lands aren't data sources. Each case also runs with nobody
  else signing in, so that a message that was renamed can't make the others pass.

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
