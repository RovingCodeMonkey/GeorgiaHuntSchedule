# About, privacy and terms (`/about`, `/privacy`, `/terms`)

Part of the [design brief](../../../DESIGN.md), which holds the product, the design system and the rules a design must keep.

For someone who wonders whose site this is, whether its dates can be trusted, and what it does with what they type. Plain
text, one column, short sections. The server sends the same words as plain HTML, so they read without JavaScript too.

- **Ways in:** "About, privacy and terms" in the ⋮ menu opens About, which links to the other two. The register page links Terms
  and Privacy under its button. Each page ends with links to the other two and the season pages.
- **Header:** Back, a home button (**Hunt search**), the page's name (its only `<h1>`), and the ⋮ menu, whose share item is "Share this page".
- **About:** what the site is, that it is **not a Georgia DNR site**, a list of where each kind of data comes from and how old
  it is (with the hunt years we have a booklet for), and the contact address. It says "run by a Georgia hunter" and names nobody.
  Screenshot: `about-phone.png`.
- **Privacy:** the date of its last change, then your location, what an account keeps, what friends see, trips, assistants (when
  `ASSISTANTS=on`), counting visits (when `STATS_URL` is set), other companies' servers, how long things stay, children, and whom to
  ask. Screenshot: `privacy-phone.png`.
- **Terms:** the official regulations decide; not an emergency service (call 911); what gets an account closed; no guarantee.
  Screenshot: `terms-phone.png`.
- **The contact address** shows on all three only when `CONTACT_EMAIL` is set. Without it the sections that need it are left out.

## The words are the owner's

They live in `API/src/domain/site-pages.ts`, which the server and the app both show, and the owner approves them. Something new that the site
stores about people, shows to others or sends to another server changes the Privacy page in the same pull request, and its date
(`SITE_TEXT_DATE`).

## Where people read dates

- **"Not a Georgia DNR site. Check the official regulations before you hunt."** stands in small dimmed text under the search results
  (cards and table, when there are any) and at the end of the area page, on every tab. "Official regulations" opens DNR's page.
- **Report a problem** is a link at the end of the area page and in a hunt's details (a card's **Details**, and the window the table's and the
  season rows' booklet button opens). It starts an email to the contact address with the area, the hunt with its dates, and the hunt year filled in, and room above
  them to say what is wrong. It never holds who the user is or where. Without a contact address the link isn't there. Screenshot: `report-a-problem-phone.png`.

## Where it is in the code

| What                   | Files                                                                                                                |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------- |
| The words              | `API/src/domain/site-pages.ts` (`@ga-hunts/api/site-pages`)                                                          |
| The pages              | `Web/src/pages/SitePages.tsx`; as HTML, `API/src/http/pages/site-content.ts`                                         |
| The line under dates   | `Web/src/components/OfficialNote.tsx`                                                                                |
| The link and its email | `Web/src/components/ReportProblem.tsx`, `Web/src/report/problemMail.ts`, `Web/src/components/booklet/HuntSource.tsx` |
