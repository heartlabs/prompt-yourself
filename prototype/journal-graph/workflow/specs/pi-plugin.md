# Pi plugin

## Context

The machine is in `workflow.md` and what a host must provide is in `harness.md`. This file is the pi
implementation: the slash commands and the key, the dialogs, the message types, the tools pi provides,
the badge, the modes, and the switch.

*See also:* [Workflow](./workflow.md)

*See also:* [Harness](./harness.md)

## Slash commands

The instrument fires the event, and the event is in `workflow.md`:

| instrument | event |
|---|---|
| `/proceed` | `human: proceed` |
| `/proceed q` | `human: quick pass` |
| `/proceed n` | `human: abandon` |
| `/workflow improve` | `human: work on the workflow` |
| `/workflow project` | `human: work on the project` |
| `workflow_advance({ state: "S4" })` | `agent: plan ready` |
| `workflow_advance({ state: "S1" })` | `agent: plan stuck` |
| `workflow_advance({ state: "S3" })` | `agent: plan wrong` |
| `workflow_advance({ state: "S6" })` | `agent: work done` |

### Rules

- Every instrument fires the event the table names, and nothing else.
- `/workflow repair` fires no event: it enters repair mode with no condition required.
- `/workflow` prints the report that `workflow_state` reports.
- `workflow_advance` takes a destination while the event names a decision: the plugin maps one to the
  other.

### The `S7` selector

- The selector offers two choices: `human: work on the workflow` and `human: back to aligning`.
- The selector owns the input while it is open, so chat is unavailable rather than discouraged.
- A dismissed selector leaves the session in `S7`, and the next typed input is swallowed and reopens
  the selector.
- `/proceed` reopens the selector and moves nothing.

### Switching to the owning session

- `/proceed s` fires no event: it switches to the session that owns the current scope's iteration.
- `/proceed s` is a noop with a warning when the current session owns the iteration, and an error
  when nothing is unfinished.

## The key

- `/proceed` has a shortkey: `⌘P` (`super+p`), with `⌃⌥P` (`ctrl+alt+p`) registered beside it as the
  fallback.
- The key has the same effect as typing `/proceed` without arguments.
- The text in the input is sent as a user message immediately after the state change, so the human
  can answer and move the machine in the same turn.
- When the state does not move, the text stays in the input untouched.
- The text also stays when the destination has chat disabled, which is `S6` → `S7`.
- An empty or whitespace-only input sends no user message, and is identical to typing `/proceed`.

## Message types

### Rules

- The transition message is a displayed custom message, not a user message.
- A user message is only ever text the human typed and submitted, exactly as written, with nothing
  added.
- Everything the plugin says is a displayed custom message. The one exception is the input text the
  key sends.

## The tools pi provides

### Rules

- The read-only tools `grep`, `find` and `ls` are active wherever `bash_approved` is available.
- A read-only tool the human configured stays the human's. The plugin does not take the tool away
  where the shell is free.

## Pi UX

- The plugin shows the state as a badge on the editor's bottom border: right-aligned, flush with the
  terminal edge, just below the input.
- Every state carries one disambiguating word next to the number. The words: `S1 (ALIGN)`,
  `S2 (SPEC)`, `S3 (PLAN)`, `S4 (IMPLEMENT)`, `S5 (QUICK)`, `S6 (TEST)`, `S7 (NOTES)`, `S8 (REPAIR)`.
- The word is bold and colour-coded: accent in `S1`–`S3` and `S5`, success in `S4`, warning at `S6`.
- Repair mode and a block by another session are errors. Being blocked is colour only, with no
  marker character.
- The badge costs no extra line.
- A session that owns no iteration **in the current scope** is in a quick pass while in `S4`–`S6`,
  and the badge says so: `S4 (IMPLEMENT · NO ITERATION)`.
- The badge announces the absence in text rather than in another colour. Outside `S4`–`S6` having no
  iteration is normal and unmarked.
- The badge shows the current scope's state. The workflow scope is marked in words:
  `S3 (PLAN · WORKFLOW)`, and a quick pass there reads `S4 (IMPLEMENT · WORKFLOW · NO ITERATION)`.
- The project scope stays unmarked: it is the default, and the marker exists to stop the wrong tree.
- `S8 (REPAIR)` carries no scope marker: repair is session-wide and edits `workflow/` regardless of
  scope.

## Headless modes

### Rules

- `print` (`-p`) and `json` cannot show a dialog, so the workflow is off there.
- The plugin adds one line on stderr, once per process.
- This is session-wide, not per scope.
- `PI_WORKFLOW=1` turns the workflow on for that invocation, and the gates that need a keypress
  still cannot be passed.
- `rpc` has dialogs, so the workflow governs there as usual.

## The switch

### Rules

- `/workflow disable` stops the machine governing that session immediately, for both scopes, and the
  agent gets back exactly the tools the human configured.
- `/workflow enable` turns the workflow back on.
- The switch does nothing else: both plans, the records and the session's states are left exactly as
  they are.
- `/workflow enable` or a restart returns the session to the scope that is current, and each scope to
  the state that scope holds.
- The switch affects only the session where the human uses it, and nothing about the switch is
  persisted. `/reload` brings the workflow back, and removing `.pi/settings.json` turns the workflow
  off for good.
- While the workflow is off, `/workflow enable` is the only instrument that acts, and the rest are
  answered with an error. `/workflow` with no argument says that the workflow is off.
- Being off means inert, not skipped: nothing starts and nothing ends an iteration.
- `/workflow disable` answers in `S8`, and it is the way out of a repair mode that is broken.
- Resilience comes from abstaining from the switch, and from repair mode catching what the plugin
  cannot explain. The plugin never disables itself.
