# Plan: Corps of Engineers hunting areas and rule checks

<!-- plan
index: Corps hunting areas and rule checks
status: Parked
next: Owner gets Allatoona's and W.F. George's permit maps; staff upload the areas
mockups: no
-->

Status: **Parked** (Dec 15, 2026): waits on maps only the owner can get. Split off the area maps and Corps lands plan
when its last step merged ([history](../history/2026-12-area-outlines-and-corps-lands.md), sections 5.3 and 5.5).

## Why

A Corps lake's outline today is worked out from federal maps: the project's land minus the lake, its recreation
areas and DNR's WMAs (`basis: 'corps'`). The area page says so, and that only the project's designated hunting areas
are open. Where a permit covers only those areas, hunters need the areas themselves:

- **Allatoona Lake**: 11 designated areas, mailed with the $25 permit (recreation.gov).
- **Walter F. George Lake**: 8 designated areas, with the $20 permit (recreation.gov).
- **Hartwell Lake**: the named archery areas (Hartwell Dam Quarry and others), on the project's hunting page.

The Corps rules (`seed/corps-lands.json`) carry an `as_of` date, and README asks staff to review them each fall.
Nothing watches them, because the projects' pages answered 403 to automated requests in December 2026.

## What to do

1. **Areas as staff shapes** (owner's workstation: recreation.gov's PDFs couldn't be fetched from the sandbox).
   - Get each project's hunting map (the permit's PDF, or the project page's).
   - Check whether it is a GeoPDF (`/VP`, `/Measure` in the page dictionary). If it is, read the areas' paths with
     the georeferencing (`infra/pdf/page-shapes.ts` plus `proj4`, as the area maps plan's section 4.5 described).
     Otherwise trace them.
   - Upload them on each land's admin page (Shapes). A staff shape wins over the worked-out outline, and the area
     page's boundary line goes away (no line for staff shapes).
2. **A rule check**, only if recreation.gov's permit pages can be read politely: a conditional GET at `DNR_WEB_RPM`
   with a generic User-Agent. It would be a probe on the `corps-lands` source's daily check that leaves a note when a
   page changes, as the rut and bear checks do. Nothing is staged automatically.

## Tests

- Item 1 is data: check each land's area page by eye, and that `GET /api/public-lands/:id` returns the staff shapes
  with `outlineSource: null`.
- Item 2 follows `test/services/data-checks.test.ts` (fake probes: unchanged page, changed page, 403 back-off).
