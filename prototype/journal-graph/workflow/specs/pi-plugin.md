# Pi plugin

## Context

The pi plugin is the concrete harness implementation. This file locks into the spec set what is specific to pi: the triggers, the dialogs and the message types.

*See also:* [Workflow](./workflow.md)

*See also:* [Harness](./harness.md)

## Slash commands

### About
The table below names the trigger of each event: of the transition table, of the session events
and of the plugin events.
- the human fires a slash command (starting with `/`)
- the agent fires a tool call (`workflow_advance`)

### Events
| trigger | event |
|---|---|
| `/proceed` | `human: proceed` |
| `/proceed q` | `human: quick pass` |
| `/proceed n` | `human: abandon` |
| `/proceed s` | `human: go to owner` |
| `/workflow improve` | `human: work on the workflow` |
| `/workflow project` | `human: work on the project` |
| `/workflow repair` | `human: repair` |
| `/workflow disable` | `human: workflow off` |
| `/workflow enable` | `human: workflow on` |
| the `S7` selector's `back to aligning` | `human: back to aligning` |
| `workflow_advance({ state: "S4" })` | `agent: plan ready` |
| `workflow_advance({ state: "S2" })` | `agent: plan stuck` |
| `workflow_advance({ state: "S3" })` | `agent: plan wrong` |
| `workflow_advance({ state: "S6" })` | `agent: work done` |

`/workflow` alone fires no event: it prints the report that `workflow_state` reports.

### Rules

- Every trigger fires the event the table names, and nothing else.

### The `S7` selector

- The selector is a pi dialog that lists choices. In `S7` the selector offers the state's only transition, `human: back to aligning`, beside a
  switch to the other scope.
- When the workflow refuses an event in `S7`, the selector opens again.
- While the selector shows, the selector owns the input, so chat is unavailable rather than discouraged.
- A dismissed selector reopens on the next typed input, which the selector swallows.

### Going to the owning session

- When the current session owns the open iteration, the refusal of `human: go to owner` is a warning
  notification.
- When the current scope holds no open iteration, the refusal of `human: go to owner` is an error
  notification.

## The key

- `/proceed` has a key: `⌘P` (`super+p`), with `⌃⌥P` (`ctrl+alt+p`) registered beside it as the
  fallback.
- The key has the same effect as typing `/proceed` without arguments.
- Immediately after the state change, the plugin sends the text in the input as a user message,
  pi's message type for text the human typed.
  *Why:* the human answers and moves the machine with one key.
- When the state does not move, the text stays in the input untouched.
- When the destination has chat disabled, the text also stays.
- An empty or whitespace-only input sends no user message.

## Turning the workflow off

### Context

In situations where the workflow might get in the way of the human, we want a quick way to turn it
off and on again.

### Plugin events

| event | effect |
|---|---|
| `human: workflow off` | turns the workflow off in this pi instance |
| `human: workflow on` | turns the workflow on in this pi instance |

### Rules

- `/workflow disable` turns every feature of the plugin off, so that pi behaves exactly as
  without the plugin. The agent gets back exactly the tools the human configured.
- `/workflow enable` turns the workflow back on.
- `/workflow disable` and `/workflow enable` leave both plans, both open iterations and the sessions' states exactly as they are.
- Both commands affect only the pi instance where the human uses them, and the plugin persists
  nothing about them. `/reload` brings the workflow back.
- While the workflow is off, `/workflow enable` is the only workflow command that acts. The plugin
  answers every other workflow command with an error.
- The plugin never disables itself, except in the headless modes below.

## The tools pi provides

### Rules

- The plugin never removes a read-only tool the human configured.

## Message types

### Rules

- A user message is only ever text the human typed and submitted, exactly as written, with nothing
  added.
- Everything the plugin says, other than a notification, is a displayed custom message, the
  transition message included. The one exception is the input text the key sends.

## Where the stored data lives

### Rules

- The plugin stores the open iteration of each scope outside the repository, one file per scope,
  at the path `artifacts.md` names.
- The plugin stores what `harness.md` keeps across a restart for each session in pi's session file,
  one entry per session.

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
- The badge shows the current scope's state. The badge marks the workflow scope in words:
  `S3 (PLAN · WORKFLOW)`.
- The project scope stays unmarked: it is the default, and the marker exists to stop the wrong tree.
- In repair mode, the badge shows `REPAIR` instead of the state, with no scope marker.
  *Why:* repair is not scope-specific.

## Headless modes

### Rules

- `print` (`-p`) and `json` cannot show a dialog, so the workflow stays off there.
- When headless mode keeps the workflow off, the plugin adds one line on stderr to indicate that.
  *Why:* an agent may use headless mode to test its own changes and may forget to turn the workflow on.
- Headless mode keeps the workflow off for the whole session, not per scope.
- `PI_WORKFLOW=1` turns the workflow on for that invocation, and the human still cannot fire the
  events that need a key.
- `rpc` has dialogs, so the workflow governs there as usual.
