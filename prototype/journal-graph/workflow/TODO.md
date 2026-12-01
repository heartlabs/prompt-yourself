# TODO

Gaps between the spec (`specs/workflow.md`) and the code, and decisions the spec defers. One entry
per item; move an entry into the spec once it is agreed what it should do.

## The tool baseline

- A session whose baseline is **unknown** — first seen while the plugin already governed
  it, so no pre-governance set was ever observed — can never edit again, because the
  plugin refuses to guess what the human configured. An unknown baseline only withholds:
  no `edit`, no `write`, and no `bash` in the states that allow them. The recovery is
  manual and one-time: `/workflow disable`, then `/reload`, then `/workflow enable` — the
  start after the disable records the real set, because the plugin's own tools are not
  active when it captures. `toolBaseline` in `src/extension.ts`.

## Rule 15: implementation nouns in a spec

- `specs/spec.md` rule 15 forbids a framework name, a function name and a table name in a rule. The
  set breaks it in about fifteen places: `setStatus()` and `setFooter()` in the badge reasoning, the
  `tool_call` handler, `console.error` and `src/quiet.ts` in the muted host warning,
  `.pi/settings.json` and `workflow/package.json` in Running the plugin,
  `node workflow/tools/cache-report.mjs`, `keybindings.json`, and the agent-facing tool names
  `bash_approved`, `workflow_advance` and `workflow_state`. This needs its own iteration. The open
  question is which of the three groups may stay: the tools the agent calls are the contract, the
  artifact paths may be the map's business, and the pi-internal names are explanations that could
  live in a `*Why:*` line or outside the spec.

## The state block format

- The nine state blocks use the fields **Purpose**, **Owner**, **May**, **Must not**, **Entered
  from**, **Guidelines**, **Exit** and **Transitions**. `**May**` and `**Must not**` read as the
  keywords `MAY` and `MUST NOT` although they are labels, which is exactly the ambiguity BCP 14
  warns about. The format needs an iteration of its own: rename the fields, decide which are
  required, and decide where a `SHOULD NOT` belongs once the labels no longer collide with the
  keywords.

## Rule scope and repetition

- A rule in a state block is valid only in that state, so a line that repeats across state blocks
  ("No input → stays.", "`workflow_advance` → not available.") is not a duplicate under rule 12: each
  occurrence is unique inside its own scope. Ruled by the human in iteration 10. A shared rule could
  be lifted above the state blocks one day, but that is a restructure with no defect behind it and is
  deferred until the state block format changes.

## Review checks as gates

- Five items in `## Reviewing a spec` are `SHOULD NOT` today, because the plugin does not refuse a
  transition when one fails. Making them `MUST NOT` means the plugin refuses `G3` — or whatever
  gate applies — when a check fails: the lowercase obligation word, the sentence over 25 words, a
  rule stated twice, an event without an outcome, a term without a glossary entry. Two of the five
  are greppable today, which is why they are the first candidates.
