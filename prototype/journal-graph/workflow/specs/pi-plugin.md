# Pi plugin

## Context

The pi plugin is the concrete harness implementation. It focusses on pi specifics like the exact user input methods, the dialogs and the message types and other pi specific details the human wants to lock into the spec.

*See also:* [Workflow](./workflow.md)

*See also:* [Harness](./harness.md)

## Slash commands

### About
Below table specifies which trigger can be used to fire one of the events described in the workflow.
- human can trigger via a pi command (starting with `/`)
- agent can trigger via a tool call (`workflow_advance`)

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

- The selector offers two choices: `human: work on the workflow` and `human: back to aligning`.
- The selector owns the input while it is open, so chat is unavailable rather than discouraged.
- A dismissed selector reopens on the next typed input, which the selector swallows.

### Switching to the owning session

- `/proceed s` fires no event: it switches to the session that owns the current scope's iteration.
- `/proceed s` is a noop and notifies with a warning when the current session owns the iteration, and an error
  when nothing is unfinished.

## The key

- `/proceed` has a shortkey: `⌘P` (`super+p`), with `⌃⌥P` (`ctrl+alt+p`) registered beside it as the
  fallback.
- The key has the same effect as typing `/proceed` without arguments.
- The text in the input is sent as a user message immediately after the state change.
- The human can therefore answer and move the machine in the same turn.
- When the state does not move, the text stays in the input untouched.
- The text also stays when the destination has chat disabled.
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
- The badge shows the state's name, which `workflow.md` states, in parentheses after the number:
  `S1 (ALIGN)`.
- The name is bold and colour-coded: accent in `S1`–`S3` and `S5`, success in `S4`, warning at `S6`.
- Repair mode and a block by another session are errors. Being blocked is colour only, with no
  marker character.
- The badge costs no extra line.
- The badge shows the current scope's state. The workflow scope is marked in words:
  `S3 (PLAN · WORKFLOW)`.
- The project scope stays unmarked: it is the default, and the marker exists to stop the wrong tree.
- `S8 (REPAIR)` carries no scope marker
  **Why:** repair is session-wide, not scope specific.

## Headless modes

### Rules

- `print` (`-p`) and `json` cannot show a dialog, so the workflow is off there. 
- When the workflow is turned off in headless mode, the plugin adds one line on stderr to indicate that.
  **Why:** An agent may use headless mode to test their own changes and may forgot to turn it on. This reminds them.
- This is session-wide, not per scope.
- `PI_WORKFLOW=1` turns the workflow on for that invocation, and the gates that need a keypress
  still cannot be passed.
- `rpc` has dialogs, so the workflow governs there as usual.

## The switch
### Context
In situations where the workflow might get in the way of the human, we want a quick way to turn it
off and on again.

### Rules

- `/workflow disable` turns every feature of the plugin off, so that pi behaves as if the plugin was
  not installed. The agent gets back exactly the tools the human configured.
- `/workflow enable` turns the workflow back on.
- The switch does nothing else: both plans, the records and the session's states are left exactly as
  they are.
- The switch affects only the pi instance where the human uses it, and nothing about the switch is
  persisted. `/reload` brings the workflow back.
- While the workflow is off, `/workflow enable` is the only workflow command that acts. The rest are
  answered with an error.
- The plugin never disables itself.
