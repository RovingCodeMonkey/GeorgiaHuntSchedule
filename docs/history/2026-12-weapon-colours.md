# Plan: weapon colours that colour-blind hunters can tell apart

> **Historical record** (December 2026). It predates any later change to the calendar's colours; the current rule
> is DESIGN.md rule 2 ([DESIGN.md](../../DESIGN.md)), checked by `Web/test/calendar/weapons.test.ts`.

Status: **Done** (PR #100, Dec 2026). Asked for by the owner on Dec 9, 2026; on Dec 15 the owner asked for the
build, which took the recommended answers to section 6 (the grey changes too; no pattern). Built as
`fix/weapon-colours`.

## How the build differed from the plan

- Built as planned: violet for Primitive Weapons, the darker and lighter greys for other weapons, the palette test.
- The test also pins its simulation to the plan's own figures (old brown–orange 0.092 and teal–grey 0.053 for
  protans), so a slip in the matrices or the colour maths can't make it pass by accident. Section 2's numbers come
  from the simulation on **linear** RGB; applied to gamma-encoded values it gives different ones.
- With the new colours the closest pairs for protans and deutans are 0.142 (Archery – Other, deutan, light mode) and
  0.119 (Archery – Primitive, deutan, dark mode), as section 4 said; for tritans 0.096 (Primitive – Other, light
  mode). All are above the test's floors (0.10, and 0.08 for tritans).

## 1. Context

The season calendar colours each bar by weapon (DESIGN.md rule 2; `WEAPON_COLORS` in `Web/src/calendar/weapons.ts`):
Archery teal, Primitive Weapons saddle brown, Firearms hunter orange, every other weapon warm grey. The owner reports
that **Primitive Weapons and Firearms look alike to colour-blind people**. That's right: brown and orange differ in
hue only along the red–green axis, which red-blind (protan) and green-blind (deutan) eyes don't see, so what is left is
a small difference in lightness.

Every bar already names its weapon (rule 7), so nobody is misled, but the colour is meant to let a hunter scan a week
at a glance, and for about 1 in 12 men it doesn't. The calendar-planner plan
([2026-12-calendar-planner](2026-12-calendar-planner/README.md)) leans on these colours more: its My hunts view shows
Interested hunts as outlined bars, where only a thin edge carries the colour.

## 2. Measurements

Each pair of colours was put through the Machado et al. (2009) colour-vision simulation at full severity, then
compared in OKLab (distance ΔE; 0.02 is about the smallest difference anyone sees, 0.1 is clearly different). The
throwaway script that produced these numbers isn't kept; section 5's test does the same check.

Today, light mode (bars on white cards):

| Pair                   | Normal | Protan    | Deutan | Tritan |
| ---------------------- | ------ | --------- | ------ | ------ |
| Primitive – Firearms   | 0.173  | **0.092** | 0.157  | 0.191  |
| Archery – Other (grey) | 0.114  | **0.053** | 0.093  | 0.104  |
| Archery – Firearms     | 0.298  | 0.163     | 0.221  | 0.342  |
| Archery – Primitive    | 0.200  | 0.180     | 0.155  | 0.221  |

Dark mode is worse for both weak pairs: Primitive – Firearms 0.061 protan, Archery – Other 0.034 protan.

Two findings:

1. **Primitive – Firearms**, the owner's report, is the weakest pair among the three booklet weapons.
2. **Archery – Other** is weaker still for protans. "Other weapons" (Small Game Weapons, Falconry, Not Specified…)
   is a grey whose lightness sits next to teal's, and red-blind eyes see teal as a grey-blue.

## 3. The change

**Primitive Weapons becomes violet**: Mantine violet 8 `#6741d9` in light mode (white text, 6.3:1), violet 5
`#9775fa` in dark mode (black text, 6.2:1). Violet sits on the blue side of the blue–yellow axis, which protans and
deutans keep, while orange sits on the yellow side:

| Light mode, with violet | Normal | Protan | Deutan | Tritan |
| ----------------------- | ------ | ------ | ------ | ------ |
| Primitive – Firearms    | 0.368  | 0.313  | 0.367  | 0.332  |
| Primitive – Archery     | 0.220  | 0.177  | 0.152  | 0.108  |
| Primitive – Other       | 0.244  | 0.223  | 0.230  | 0.154  |

Dark mode: Primitive – Firearms 0.292 protan, 0.324 deutan; Primitive – Archery 0.159 protan, 0.119 deutan.

Candidates tried and set aside:

- **Blue** (`#1971c2`, `#0072b2`): too close to Archery's teal for everyone (0.08–0.10, and 0.03 for tritans).
- **Reddish purple** (`#cc79a7`): close to the grey and, for protans, to teal (0.04).
- **Grape** (`#ae3ec9`): close to teal for deutans (0.075).

Violet isn't used elsewhere on the calendar. The Veteran specialty chip is violet, but tag chips sit on cards and table
rows, never on calendar bars. No accent theme is violet (Forest, Blaze orange, Slate blue, River teal).

**Why not a pattern as well.** Hatching the Primitive bars would add a non-colour cue, but bars already carry their
weapon's name, and a hatch behind text lowers its contrast. Not part of this change (section 6, question 2).

## 4. Other weapons' grey (owner's call, section 6)

Recommended in the same PR: separate "Other weapons" from the coloured bars by **lightness**, which every kind of
colour vision keeps:

- light mode: dark grey `#495057` with white text (8.2:1), from `#868e96`;
- dark mode: light grey `#dee2e6` with black text (16:1), from `#a1a7ae`.

Then every pair of the four colours is at least 0.14 apart for protans and deutans in light mode (the closest is
Archery – Other for deutans) and 0.12 in dark mode (Archery – Primitive for deutans). Bars stay distinct from the page too: the dark grey is 8.2:1 on white, the
light grey 11.6:1 on the dark body.

## 5. Build

- `Web/src/calendar/weapons.ts`: the second `WEAPON_COLORS` entry becomes
  `{ fill: '#6741d9', text: '#ffffff', darkFill: '#9775fa', darkText: '#000000' }`, and its comment names violet;
  with section 4, `OTHER_WEAPON_COLOR` becomes `{ fill: '#495057', text: '#ffffff', darkFill: '#dee2e6', darkText:
'#000000' }`.
- **Test** (`Web/test/calendar/weapons.test.ts`): a small pure helper in the test file simulates protan, deutan and
  tritan vision (Machado 2009, severity 1) and measures OKLab distance. It checks, for light and for dark mode:
  - every pair of `WEAPON_COLORS` and `OTHER_WEAPON_COLOR` is at least 0.10 apart for protans and deutans and 0.08 for
    tritans (today's colours fail it: 0.092 and 0.053);
  - every bar's text is at least 4.5:1 on its fill (rule 2 says so; nothing checks it today).
- No API change: `weaponOrder` is untouched, and the colours stay by position.
- Calendar screenshots (`docs/design/screenshots/calendar-phone.png`, `calendar-desktop.png`) are re-taken by the e2e
  run.
- The calendar-planner mockups (`docs/history/2026-12-calendar-planner/mockups/*.html`) are history now (that plan
  is built) and keep the old colours; My hunts' bars take the new ones from `WEAPON_COLORS` like every other bar.

## 6. Open questions

1. **Other weapons' grey** (section 4): change it in the same PR? Recommended: yes. It is the weaker pair, and the same
   readers are affected.
2. **A pattern on Primitive bars** as well as the colour? Recommended: no, for now. Bars name their weapon, and the
   colours above are far enough apart; revisit if hunters still mix them up.

## 7. Docs

- `DESIGN.md` rule 2: the new hex values, and one sentence that weapon colours must stay apart under colour-blind
  simulation (the test in section 5).
- Root `CLAUDE.md` ("Season calendar", weapon colours): name the palette test.
- The calendar-week-bars history keeps its colours as a record; nothing to change there.

## 8. Verification

- `npm run check`: the new palette test fails on today's colours and passes on the new ones.
- `npm run test:e2e`: the calendar tests pass; look at the new calendar screenshots in light and dark mode.
- By eye: the desktop calendar in light and dark mode through a colour-blindness simulator (Chrome DevTools,
  Rendering → "Emulate vision deficiencies": protanopia, deuteranopia, tritanopia).
