# Choosing a model and effort

Which model builds a pull request, in Claude Code and in Antigravity, and how a wrong choice makes the next one better. Every tool
follows this file. Change the rules here, and nowhere else. The names were checked against
[Antigravity's model list](https://antigravity.google/docs/models/) on December 25, 2026.

## Choosing for a PR

1. **Use what the plan names,** always: its build order, or the `build` (Claude Code) and `gemini` (Antigravity) lines of its `plan`
   block for the next PR.
2. **When it names none, read before choosing.** Read all of that PR's part of the plan and look at the code it names. Never go by the
   title or the length.
3. **Check it against the [signs](#signs-that-need-more) and the [lessons](#lessons).** The highest level that any of them asks for is
   the PR's level.
4. **In doubt, or if it could go either way, take the higher level** (the owner, Dec 24, 2026). Too much effort costs a little; too little
   costs the work twice.
5. **Write the choice into the plan before building:** both lines, from the same row below, so that the other tool gets it too. Then run
   `npm run plans -- --check`.

## Levels

The level describes the work, and each tool has its own setting for it.

| Level           | Claude Code    | Antigravity         | For                                                                                                                    |
| --------------- | -------------- | ------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| **Small**       | Sonnet, medium | Helium, high        | A finished plan with approved pictures, one part of the app, no migration, and tests that would catch a mistake        |
| **Small, long** | Sonnet, high   | Helium, high        | The same, but with many files or steps to keep in line with each other                                                 |
| **Standard**    | Opus, medium   | Orchestrator (Neon) | The default: API and Web together, ordinary migrations                                                                 |
| **Careful**     | Opus, high     | Neon, high          | A mistake would reach someone's privacy, security or saved data, or be hard to notice                                  |
| **Critical**    | Opus, high     | Neon, extra         | A mistake could leave someone overdue without help, let a stranger in, damage the database, or take the live site down |

- `Orchestrator (Neon)` plans with Neon and edits with Helium. `Hydrogen, high` stands in where Helium isn't available.
- Haiku, and Helium at low or medium, are for small lookups handed to a helper, never for a PR.
- Fable, or `xhigh` and `max` in Claude Code, only when `Opus, high` has failed twice on the PR.

## Signs that need more

Lessons add to this list. A PR with any of these is at least at the level named:

- **Careful:** personal data or who may see it, what a browser keeps offline, exports of someone's account, security settings.
- **Critical:** overdue timers and notices, anything that can mark someone safe, sign-in and account linking, addresses the server fetches for someone, live connections
  (WebSockets), worker threads that share the database, the booklet parser and anything that changes or merges stored hunts, the
  production server and its backups.

## When the choice was wrong

Only too little counts. The work **struggled** when one of these happened and a stronger setting would likely have avoided it:

- the same step failed twice, or CI still failed after two real attempts;
- the approach had to be thrown away, or a review found a serious mistake that the plan had warned about;
- the model or effort was raised partway, or the owner says it should have been higher.

A flaky test, missing access or an unclear plan is not a wrong choice. Fix that instead.

Then, whichever tool is building:

1. **Say so at once,** with the reason. Go up one level for the rest of the PR: raise the effort in the same session, but start a new
   session for another model, with what was learned written into the plan.
2. **Write a lesson below, in the same PR.** If the PR has merged already, whoever finds out opens a small documents PR for it.
3. **Change this guide so the next choice is right:** add or sharpen a sign, or move a kind of work to a higher level. If nothing could have
   shown it beforehand, the lesson says so.
4. **Look through the unbuilt plans** for the same sign, and raise their `build` and `gemini` lines in the same PR.
5. Tell the owner in one line what changed.

Every PR description carries a `Built with` line (the `ship-pr` skill), so the question is asked each time.

## Lessons

Newest first. Read them before choosing. Each has these five lines, which `scripts/agent-docs.test.mjs` checks:

```markdown
### 2027-01-15: Short title (#123)

- **Built with:** the tool, model and effort used, and what the plan asked for
- **What went wrong:** what failed, and how it was noticed
- **Earlier sign:** what in the plan or the code would have shown it
- **Guide change:** what changed above, or "none", and why
- **Other plans:** the plans raised for the same sign, or "none"
```

None yet.
