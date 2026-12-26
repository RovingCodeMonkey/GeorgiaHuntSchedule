# AI assistant guide (`/ai-assistant`)

Public, lazy-loaded guide for connecting an AI assistant to `/mcp` and building a season-planning prompt. When
`ASSISTANTS=off` (`assistantUrl` is `null`), nothing links here and the page shows only the spreadsheet route.

- **Layout:** single column on phones (`1 → 2 → 3 → 4 → If something goes wrong → footer`), two columns on desktop
  (`1fr 1.6fr`: Connect, FAQ and footer on the left; prompt builder, follow-ups and Check/Save on the right).
- **1. Connect it once:** segmented tabs for **Claude** (default; nothing remembered), **ChatGPT**, and **Other**.
  - **Claude:** three computer-first steps, **Add to Claude** (pre-filled connector install link), and plan footnote.
  - **ChatGPT / Other:** endpoint URL with **Copy** (and selection + alert fallback on failure) and a link back to
    search for the spreadsheet flow.
- **2. Ask for a plan:** preset chips (**Peak rut and bonus**, **Close to home**, **A week off**, **New to public
  land**), Animal (**Deer** / **Turkey**), Days (**Weekends** / **Any day** / **Set dates**), Distance (**Anywhere** /
  **60 miles** / **120 miles** + town input kept strictly in page state), numbered priority chips in tapped order
  (**Peak rut** and **Success rate** hidden for Turkey), quota/rules checkboxes, live prompt preview (`aria-live`),
  **Copy prompt**, and **Copy and open Claude** (copies prompt and opens an empty Claude chat without putting the
  prompt or town in the URL).
  - Signed in with unbooked free days on the Availability tab, **Set dates** starts pre-filled with them (never in the
    URL).
- **3. Then make it yours:** four follow-up prompts with individual **Copy** buttons; the example date is computed from
  the current hunt year (second Saturday of November).
- **4. Check it and save:** explains the review page, that nothing is saved until **Save**, and that linked accounts can
  press **Approve in the chat** instead.
- **If something goes wrong:** three `<details>` rows for troubleshooting and what the assistant sees (including that it
  sees **My hunts** only when linked, with a link to `/privacy`).
- Screenshots: `assistant-guide-phone.png`, `assistant-guide-desktop.png`.

| Part                    | Where it lives                                        |
| ----------------------- | ----------------------------------------------------- |
| Guide page & CSS layout | `Web/src/pages/AssistantGuidePage.tsx`, `.module.css` |
| Connection tabs         | `Web/src/assistant/connect.tsx`                       |
| Prompt builders & URLs  | `Web/src/assistant/prompts.ts`                        |
