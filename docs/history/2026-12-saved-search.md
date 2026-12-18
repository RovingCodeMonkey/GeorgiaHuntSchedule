# Plan: remember the search for signed-in users

Status: **Done** (Dec 18, 2026), as `feat/saved-search` (migration `0039_saved_searches.sql`).

> Historical record, kept for why the remembered search works the way it does. The current rules are in
> [DESIGN.md](../../DESIGN.md) ("Filters", "Account and security", rule 4) and
> [docs/architecture/api-auth-and-social.md](../architecture/api-auth-and-social.md) (Saved search).

When a signed-in user comes back to the search page, it opens on the filters they last used, on any device. Signed-out
visitors and every link with filters in it work exactly as today.

## 1. What exists today

- **Filters live in the URL** (`Web/src/search/schema.ts`, `searchSchema`, validated by the `/` route in
  `Web/src/app/router.tsx`). A bare `/` opens the default search: latest hunt year, "Open now", public land, no
  other filters. Nothing about the search is remembered between visits.
- Changes go through `useSearchController()` (`Web/src/search/useSearchState.ts`): `update(patch)` (via `withPatch`
  and `withoutStaleRut`) and `reset()` ("Clear all": keeps side, year, view and calendar day, sets `when=any`). The
  page also calls `update(…, { replace: true })` itself to drop stale values (year reconcile, stale rut).
- **Already remembered, but not per search:** the zustand store (`Web/src/state/ui.ts`, localStorage) keeps the
  user's location, base map, accent and share choice on the device. The account keeps the **My marks** choice
  (`user_settings.show_marks`, `PUT /api/me/settings`, returned in `GET /api/me` as `me.user.show_marks`,
  optimistic write in `useSetShowMarks`, `Web/src/marks/useMarks.ts`).
- **API:** `user_settings` (migration `0009`, later columns for friends) is one row per user, created on the first
  change. `GET /api/me` (`API/src/http/routes/auth.ts`) is fetched by every page and is `no-store`. `/api/me/*`
  routes (`API/src/http/routes/me.ts`) use `requireSession` and a per-user write limit (120 a minute).
- **DESIGN.md rule 4:** filters belong in the URL; marks and My marks are the personal exception. **Rule 1:** the
  user's location is never sent anywhere but the search and export requests. **Rule 8:** public pages never need
  sign-in and never load the sign-in code.
- **Sign-in at launch:** the AWS plan's open question is effectively answered yes (its section 6, Dec 5: marks and
  friends need it). Accounts stay invite-only, so this feature only reaches invited users at first.

## 2. What changes for the hunter

- **Coming back:** a signed-in user who opens the site's bare address (`/`, also the header title link) gets their
  last search: side, filters, dates choice, distance, sort, page size and view. The URL shows it, so Back, sharing
  and bookmarking work as usual.
- **Links always win.** A URL with any filter in it (a shared link, a bookmark, the area page's "hunts here", a
  quick filter) opens as written and is never replaced by the saved search.
- **What is saved is what they changed.** The saved search is updated a moment after the user changes a filter on the
  search page (including "Clear all", the side switch and the quick filters). Opening someone's shared link does not
  overwrite it until the user changes something there.
- **"Clear all"** clears the filters and is saved like any change, so the next visit opens clean.
- **Not saved:** the hunt year (every visit opens on the latest season, see open question 2), the page number, the
  calendar's day (`on`, it is relative to today) and `near` (a shared location). The user's own location stays on the
  device as today (rule 1).
- **Stale values** are handled like an old link: values the latest year doesn't have are dropped with the existing
  "removed after switching years" notice; picked dates that have fully passed fall back to the default "Open now"
  (`when` unset); a rut or deer-only choice without Deer is dropped.
- **Account page:** a "Search" section with a switch **Remember my last search** (on by default) and a **Forget my
  saved search** button. Turning the switch off also forgets it. Nothing new shows for signed-out visitors (rule 8).
- **Signing out** leaves the current page as it is; the saved search stays on the account. Another user signing in on
  the same device gets their own on their next bare `/` visit.

## 3. Design choices (with the reasoning)

1. **Saved as the URL's own shape.** The stored value is the search page's search params (`SearchState`, minus the
   fields in section 2). Restoring is a navigation to `/` with those params, so it passes through `validateSearch`
   again. That means every compatibility rule that protects old links protects saved searches for free:
   `.catch(undefined)` on bad values, the filter-groups plan's `migrateSpecifications`, `withoutStaleRut`,
   `withoutStaleSpecifics`, and the year reconcile. No separate schema version or migration code is needed when the
   filters change shape.
2. **Server-side on the account, not localStorage.** The user asked for it when logged in, and the account already
   holds the My marks choice "so it follows the user to other devices". It also keeps a shared computer from
   carrying one person's search to the next.
3. **Delivered in `GET /api/me` without blocking initial load.** Signed-in visitors fetch `/api/me`, and the
   body is small (capped at 4 KB, section 4.2). Bare `/` must **not** block anonymous or offline visitors waiting on
   `GET /api/me`: restore asynchronously once `useMe()` resolves (or only gate when a signed-in session state is
   known).
4. **One saved search per page key.** The table is keyed by `(user_id, page)`, with only `search` used now, so the
   harvest page (open question 3) or named saved searches later need no new migration.
5. **Automatic, not a "Save" button.** "Persist" reads as "it remembers"; a button is a different feature (named
   saved searches, section 7). The switch on the account page covers users who don't want it.

## 4. API changes

### 4.1 Database (`API/src/infra/db/sqlite/schema.ts`, new migration `0038_saved_searches.sql` via `npm run db:generate`)

```ts
/** The last search a user made on a page, as that page's URL search params (JSON). Personal, not audited. */
export const savedSearches = sqliteTable(
  'saved_searches',
  {
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    /** Which page: only 'search' for now. */
    page: text('page', { enum: ['search'] }).notNull(),
    /** JSON object of URL search params. */
    search: text('search').notNull(),
    /** ISO timestamp. */
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.page] })],
);
```

And in `user_settings`: `rememberSearch: integer('remember_search', { mode: 'boolean' }).notNull().default(true)`.
Deleting the user deletes the rows (cascade), like marks.

### 4.2 Domain (`API/src/domain/saved-search.ts`, new) and store

- `SAVED_SEARCH_PAGES = ['search'] as const`.
- `SavedSearchSchema`: a Zod object of the search page's **savable** keys, each loose but bounded, so the API never
  stores junk and never has to know the filter vocabulary:
  - lists (`location_type`, `location_name`, `county`, `animal`, `animal_group`, `weapon`, `specification`,
    `specialty`, `rut`, `land_change`):
    `z.array(z.string().min(1).max(200)).max(200)`;
  - `public_land`: positive integers, max 200;
  - `scope`, `when`, `view`, `events`, and the calendar's `cal`, `period`, `mine` (My hunts): short strings;
    `start_date`/`end_date`: ISO dates; `include_undated`: boolean; `radius_miles`, `page_size`: numbers; `sort`: up to 5
    strings;
  - `.strict()`: an unknown key (for example `near`, `season`, `page`, `on`) is a 400, so a Web bug that tries to send
    the location is caught in tests rather than stored. Whole body capped at 4 KB (checked on the serialised JSON).
  - The Web stays the authority on what each value means (section 5.2 re-validates on restore).
- `SavedSearchStore` in `API/src/domain/stores.ts`: `get(userId, page)`, `set(userId, page, search)`,
  `clear(userId, page)`, plus `getRemember(userId)` / `setRemember(userId, on)` (on `user_settings`, like
  `getShowMarks`). `set` is a no-op while `remember_search` is off; `setRemember(false)` also deletes the rows.
  SQLite implementation `API/src/infra/db/sqlite/saved-search-store.ts`, wired where the other stores are.

### 4.3 Routes

- `GET /api/me`: `MeUser` gains `saved_search: SavedSearchDto | null` (the `search` page's value, or null when there is
  none or remembering is off) and `remember_search: boolean`.
- `PUT /api/me/searches/:page` `{ search }`: saves it and answers `{ saved: true }`. Same `requireSession` and write
  limit as marks.
- `DELETE /api/me/searches/:page`: forgets it.
- `PUT /api/me/settings` accepts `remember_search` beside `show_marks` (both optional, at least one given; the schema already enforces that), so the
  account page has one settings write.
- Types flow to the Web through `rpc.ts` as usual.

## 5. Web changes

### 5.1 Pure helpers (`Web/src/search/saved.ts`, new, unit-tested)

- `SAVED_KEYS`: the keys of `SearchState` that are saved (everything except `season`, `page`, `on`, `near`), typed so
  a key added to `searchSchema` must be classified here (a `satisfies Record<keyof SearchState, boolean>` table).
- `toSaved(search): SavedSearch`: picks `SAVED_KEYS`, runs `compactSearch`.
- `fromSaved(saved, today): SearchState`: drops `when=dates` whose `end_date` (or, open-ended, whose `start_date`
  window) is before `today`; the rest is left to the route's `validateSearch`.
- `hasFilterParams(search)`: true when the URL carries anything other than `view` (so a bare `/` or `/?view=map`
  restores, any filter does not).
- `sameSearch(a, b)`: compares by sorted-key JSON, to skip a save that changes nothing.

### 5.2 Restoring (`Web/src/app/router.tsx` / search mount)

Without blocking anonymous or offline first paint on `/api/me`:

- When `hasFilterParams(search)` is false and the visitor is signed in with `me.user?.saved_search` (once `useMe()`
  resolves, or in `beforeLoad` when `['me']` is already cached in `queryClient`), navigate with `replace: true`
  (`to: '/', search: fromSaved(saved, todayIso())`). `replace` keeps Back from bouncing to the bare URL; anonymous
  and offline visitors render the default public search immediately without waiting on `/api/me`.
- Only on the first load of `/` in a visit: a module-level flag (`restoreChecked`) is set the first time this
  `beforeLoad` runs, so the title link later in the visit opens the default search as it does today. (Open question 1
  asks whether it should reapply instead.)
- `meQuery` only fetches `/api/me`; no auth client code is loaded, so rule 8 holds.

### 5.3 Saving (`Web/src/search/useSavedSearch.ts`, new)

- `useSaveSearch()` returns `save(search)`, used by `useSearchController`: `update` and `reset` call it with the
  search they navigate to, **except** `replace: true` corrections (reconcile, stale rut, stale specifics), which
  aren't the user's change. Quick filters (`quickFilterSearch`) and `ScopeSwitch`
  call it too. A shared link opened and left alone is never saved.
- Only when signed in and `me.user.remember_search`; debounced 1 s (a user ticking five animals saves once); skipped
  when `sameSearch` with the last saved value; the last saved value is written into the `['me']` cache so a later
  `refreshMe` agrees.
- On `visibilitychange` to hidden, a pending save is flushed with `keepalive` (check that the Hono client's request
  `init` passes it through; else a plain `fetch` to the same typed path).
- Failures are silent (a debug log only): remembering is a convenience, and a toast for each filter tick would be
  noise. A 401 just stops saving until the next sign-in.

### 5.4 Account page

`SearchSettingsSection` (`Web/src/pages/account/`, in a `Section` titled "Search"): the **Remember my last search**
`Switch` (optimistic on `['me']`, like `useSetShowMarks`) and **Forget my saved search** (`DELETE`, toast "Saved
search forgotten.", disabled when there is none).

### 5.5 How it fits existing filter features

- **Specialty and Hunt specifics** ([history](../history/2026-12-animal-and-specialty-filters.md)): `specialty` and the narrowed
  `specification` are ordinary list keys, saved as they are. A search saved before that change holds
  `specification=Quota`; restoring goes through `validateSearch`, so `migrateSpecifications` moves it to `specialty`
  exactly as for an old link. Deer-only specifics without Deer are dropped by `withoutStaleSpecifics`. Hidden
  specialty hunts stay hidden on a restored search with no `specialty`, which is the current default.
- **Animal quick filters** ([history](../history/2026-12-animal-quick-filters.md)): a quick filter is a user change, so it is
  saved, and a restored search that equals a quick filter shows that button pressed (`activeQuickFilter` reads the
  URL). The quick filter's "start fresh" does not change the year or view rules here.
- **My marks** stays its own account setting, unchanged.
- **Typed key coverage:** any future key added to `searchSchema` must be classified in `SAVED_KEYS` (a compile error
  until done).

## 6. Docs

- [DESIGN.md](../../DESIGN.md): Filters ("A signed-in user's last search is remembered…"), Accounts (the Search section),
  rule 4's personal exception (the remembered search is the account's, restored only on a bare address, so links still win).
- [docs/architecture/web-features.md](../architecture/web-features.md) (and [CLAUDE.md](../../CLAUDE.md)):
  `src/search/saved.ts`, `useSaveSearch`, restoring bare `/`, `me.user.saved_search`.
  [docs/architecture/api-auth-and-social.md](../architecture/api-auth-and-social.md) (and
  [API/CLAUDE.md](../../API/CLAUDE.md)): `saved_searches`, the routes, `SavedSearchSchema` refusing `near`.
- Move this plan to `docs/history/` when the PR merges.

## 7. Tests

- **API** (`API/test/http/me-searches.test.ts`, store tests): save, read back in `GET /api/me`, replace, forget;
  `near`/`season`/unknown keys refused; over 4 KB refused; 401 signed out, 404 with sign-in off; remember off → `set`
  ignored, rows deleted, `saved_search: null`; user delete cascades.
- **Web unit:** `saved.ts` (keys, stale dates, `hasFilterParams`, `sameSearch`), the typed key table; router
  `beforeLoad` restores on bare `/` and `/?view=map`, not on `/?animal=Deer`; `useSaveSearch` debounces, skips
  replace corrections and unchanged searches, and does nothing signed out.
- **Component:** account section switch and forget button (msw: extend `accountHandlers()` and `meUser()` with
  `saved_search: null`, `remember_search: true`).
- **e2e** (`e2e/marks.spec.ts`' server and `user` accounts, phone + desktop): pick Bear and "Any time", wait for the
  save, open a new context signed in as the same user at `/`, see Bear and "Any time"; open `/?animal=Turkey` and
  see Turkey; Forget, reload `/`, see the default.
- `npm run check` and `npm run test:e2e` before the PR.

## 8. Build order

One PR (`feat/saved-search`), in these commits:

1. Table, migration, store, routes, `MeUser` fields, API tests.
2. `saved.ts`, router `beforeLoad`, `useSaveSearch` wired into the controller, unit tests.
3. Account page section, component tests.
4. e2e, DESIGN.md, CLAUDE.md files.

Later, only if asked: the harvest page (`page: 'harvest'`), and named saved searches ("Deer near home", a list in
the account menu), which would add a `name` to the key.

## 9. Open questions (answered Dec 18, 2026: the recommended answer to each)

1. **Header title link.** This plan restores the saved search once per visit, so tapping the title later opens the
   default search. The alternative is that a bare `/` always restores it (the title then means "my search").
   Recommended: once per visit, as written, so the title keeps a way back to the plain default.
2. **Hunt year.** Not saved, so every visit opens on the latest season. Saving it would keep someone looking at an
   old year after the new booklet lands. Recommended: don't save it.
3. **Harvest page.** Remember its filters too? Recommended: not in this change; the table is ready for it.
4. **Signed-out visitors.** They could get the same on their own device (localStorage) with no account. You asked for
   signed-in users only, and it would change what a bare `/` means for everyone. Recommended: no, for now.
5. **Default on.** The switch starts on for every account. Recommended: on, since that is the point of the feature.

## How the build differed

- **Migration `0039`, not `0038`:** the booklet page pictures took `0038` first.
- **Restored in the search page, not the router.** `useRememberedSearch` in `SearchPage` waits for `useMe()` and then
  navigates with `replace`. A `beforeLoad` would only have helped when `['me']` was already cached, which it never is
  on the first load of a visit; the hook covers both cases with one path, and the first paint never waits.
- **Saving reads the URL the change produced.** Instead of passing each new search to `save()`, `update` (without
  `replace`), `reset` and the quick filters call `noteUserSearchChange()`, and the page saves the search it then
  shows. The side switch goes through `update`, so it needs nothing of its own. The page's own corrections use
  `replace` and are never saved.
- **Leaving the page flushes too:** a waiting save is sent (with `keepalive`) when the tab hides and when the search
  page unmounts (opening an area page within the second).
- **`PUT /api/me/searches/:page` answers `{ saved: false }`** while remembering is off, so the store and the route
  agree on what happened.
- **Not saved:** switching from Harvest back to the search page (a page switch carrying filters, not a choice made on
  the search page).
