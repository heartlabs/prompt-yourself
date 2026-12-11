# Pi plugin

## Context

The pi plugin is the concrete harness implementation. It locks into the spec what is specific to pi: the input methods, the dialogs and the message types.

*See also:* [Workflow](./workflow.md)

*See also:* [Harness](./harness.md)

## Slash commands

### About
The table below names the trigger that fires each event of the workflow.
- the human fires a slash command (starting with `/`)
- the agent fires a tool call (`workflow_advance`)

### Events
| trigger | event |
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

- Every trigger fires the event the table names, and nothing else.
- `/workflow repair` fires no event: it enters repair mode with no condition required.
- `/workflow` prints the report that `workflow_state` reports.
- `workflow_advance` takes a destination while the event names a decision: the plugin maps one to the
  other.

### The `S7` selector

- In `S7` the selector offers the state's only transition, `human: back to aligning`, beside a
  switch to the other scope.
- The scope switch is not a transition: it changes which scope is current and leaves the state of both
  scopes as it is.
- The selector owns the input while it is open, so chat is unavailable rather than discouraged.
- A dismissed selector reopens on the next typed input, which the selector swallows.

### Switching to the owning session

- `/proceed s` fires no event: it switches to the session that owns the current scope's iteration.
- `/proceed s` is a noop and notifies with a warning when the current session owns the iteration.
- `/proceed s` returns an error when nothing is unfinished.

## The key

- `/proceed` has a shortkey: `⌘P` (`super+p`), with `⌃⌥P` (`ctrl+alt+p`) registered beside it as the
  fallback.
- The key has the same effect as typing `/proceed` without arguments.
- The plugin sends the text in the input as a user message immediately after the state change.
- The human MAY therefore answer and move the machine in the same turn.
- When the state does not move, the text stays in the input untouched.
- When the destination has chat disabled, the text also stays.
- An empty or whitespace-only input sends no user message.

## The switch

### Context

In situations where the workflow might get in the way of the human, we want a quick way to turn it
off and on again.

### Rules

- `/workflow disable` turns every feature of the plugin off, so that pi behaves as if the plugin was
  not installed. The agent gets back exactly the tools the human configured.
- `/workflow enable` turns the workflow back on.
- The switch leaves both plans, both open iterations and the sessions' states exactly as they are.
- The switch affects only the pi instance where the human uses it, and nothing about the switch is
  persisted. `/reload` brings the workflow back.
- While the workflow is off, `/workflow enable` is the only workflow command that acts. The plugin
  answers the rest with an error.
- The plugin never disables itself.

## The tools pi provides

### Rules

- A read-only tool the human configured stays the human's. The plugin does not take the tool away
  where the shell is free.

## Message types

### Rules

- A user message is only ever text the human typed and submitted, exactly as written, with nothing
  added.
- Everything the plugin says is a displayed custom message, the transition message included. The one
  exception is the input text the key sends.

## Pi UX

- The plugin shows the state as a badge on the editor's bottom border: right-aligned, flush with the
  terminal edge, just below the input.
- The badge shows the state's name, which `workflow.md` states, in parentheses after the number:
  `S1 (ALIGN)`.
- The name is bold and colour-coded, and the colours differ between the states so that the current
  state pops out.
- Repair mode and a blocked session are errors and take their own colour. A blocked session is colour
  only, with no marker character.
- The badge costs no extra line.
- The badge shows the current scope's state. The workflow scope is marked in words:
  `S3 (PLAN · WORKFLOW)`.
- The project scope stays unmarked: it is the default, and the marker exists to stop the wrong tree.
- `S8 (REPAIR)` carries no scope marker.
  **Why:** repair is session-wide, not scope specific.

## Headless modes

### Rules

- `print` (`-p`) and `json` cannot show a dialog, so the workflow stays off there.
- When the workflow is turned off in headless mode, the plugin adds one line on stderr to indicate that.
  **Why:** An agent may use headless mode to test their own changes and may forget to turn it on. This reminds them.
- This is session-wide, not per scope.
- `PI_WORKFLOW=1` turns the workflow on for that invocation, and the human still cannot pass the
  gates that need a keypress.
- `rpc` has dialogs, so the workflow governs there as usual.
