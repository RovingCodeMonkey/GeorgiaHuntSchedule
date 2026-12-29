# AI assistant guide (`/ai-assistant`) and plan review (`/plan`)

Public, lazy-loaded guide for connecting an AI assistant to `/mcp` and building a season-planning prompt. When
`ASSISTANTS=off` (`assistantUrl` is `null`), nothing links here and the page shows only the spreadsheet route.

- **Layout:** single column on phones (`1 → 2 → 3 → 4 → If something goes wrong → footer`), two columns on desktop
  (`1fr 1.6fr`: Connect, FAQ and footer on the left; prompt builder, follow-ups and Check/Save on the right).
- **No answer from the site:** "Could not load this guide" with **Try again**, or that there is no signal. Only a site whose
  assistants are off shows the spreadsheet way alone.
- **1. Connect it once:** segmented tabs for **Claude** (default; nothing remembered), **ChatGPT**, and **Other**.
  - **Claude:** three computer-first steps, **Add to Claude** (pre-filled connector install link), and plan footnote.
  - **ChatGPT / Other:** endpoint URL with **Copy** (and selection + alert fallback on failure) and a link back to
    search for the spreadsheet flow.
- **2. Ask for a plan:** preset chips (**Peak rut and bonus**, **Close to home**, **A week off**, **New to public
  land**), Animal (**Deer** / **Turkey**), Days (**Weekends** / **Any day** / **Set dates**), Distance (**Anywhere** /
  **60 miles** / **120 miles** + town input kept strictly in page state), numbered priority chips in tapped order
  (**Peak rut** and **Success rate** hidden for Turkey), quota/rules checkboxes, live prompt preview (`aria-live`),
  **Copy prompt**, and **Copy and open Claude** (a link that copies the prompt and opens an empty Claude chat without
  putting the prompt or town in the URL).
  - Signed in with unbooked free days on the Availability tab, **Set dates** starts pre-filled with them (never in the
    URL).
- **3. Then make it yours:** four follow-up prompts with individual **Copy** buttons; the example date is computed from
  the current hunt year (second Saturday of November).
- **4. Check it and save:** explains the review page, that nothing is saved until **Save**, and that linked accounts can
  press **Approve in the chat** instead.
- **If something goes wrong:** three `<details>` rows for troubleshooting and what the assistant sees (including that it
  sees **My hunts** only when linked, with a link to `/privacy`).
- Screenshots: `assistant-guide-phone.png`, `assistant-guide-desktop.png`.

## Review a plan (`/plan?p=<code>`)

The page an assistant's link opens. It works signed out, loads no sign-in code, and saves nothing until **Save**.

- **Layout:** "Review your hunt plan", a line saying the dates, areas and rules come from this site, and a count ("3 hunts (1
  Bonus), 6 days. No quota drawing needed."). Hunt cards on the left; on the right (under them on phones) the save button,
  **Worth applying for** and where the rut and success figures come from. On phones the save button is fixed to the bottom.
- **A hunt card:** the area (a link), dates and rules badges (**Bonus**, **Peak rut (est.)**, "+2 more days"), **Going** or
  **Interested**, **Swap** to an alternative, and ✕ to leave it out (a dashed row with **Put back**). It warns of an overlap or "Not
  one of your free days". A hunt already marked is "Left alone unless you replace it", with a **Replace** switch.
- **Quota hunts** are ticks under **Worth applying for**, saved as Interested. A closed drawing is only named.
- **Signed out:** the button reads **Sign in to save 3 hunts** and comes back here after sign-in.
- **Saved:** "Your plan is on your calendar", with **Open My hunts**, **Make a trip**, **Export .ics** and **Undo**.
- **Trouble:** a hunt changed since the plan was made is left out and named; a broken or too large link says "Could not open
  this plan"; without signal, "This hunt plan isn’t saved offline".

| Part                    | Where it lives                                        |
| ----------------------- | ----------------------------------------------------- |
| Guide page & CSS layout | `Web/src/pages/AssistantGuidePage.tsx`, `.module.css` |
| Plan review             | `Web/src/pages/PlanPage.tsx`                          |
| Connection tabs         | `Web/src/assistant/connect.tsx`                       |
| Prompt builders & URLs  | `Web/src/assistant/prompts.ts`                        |
