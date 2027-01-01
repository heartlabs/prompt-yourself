# Interface

## Context

This file states how the human and the agent operate the harness, and how the harness shows itself.
It describes the commands, the key, the selector, the messages and the badge. The interface is the same
in every harness implementation, so the human learns it once.

The host is the coding agent that a harness implementation plugs into, such as pi or Claude Code.

*See also:* [Workflow](./workflow.md)

*See also:* [Harness](./harness.md)

## About

Each host limits what its harness implementation can do. Exceptions to the rules of this file
therefore stand in the file of the harness implementation.

## Slash commands

### About

The table below names the trigger of each event: of the transition table and of the session events.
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
| the `S7` selector's `back to aligning` | `human: done reflecting` |
| `workflow_advance({ state: "S4" })` | `agent: plan ready` |
| `workflow_advance({ state: "S2" })` | `agent: plan stuck` |
| `workflow_advance({ state: "S3" })` | `agent: plan wrong` |
| `workflow_advance({ state: "S6" })` | `agent: work done` |

`/workflow` alone fires no event: it prints the report that `workflow_state` reports.

`/workflow disable` and `/workflow enable` fire no event: they act on the harness itself.

### Rules

- Every trigger fires the event the table names, and nothing else.

### The key for `/proceed`

- `/proceed` has a key. The file of the harness implementation names the key, and each input for
  which the harness ignores the key.
- When the harness does not ignore the key, the key has the same effect as typing `/proceed` without
  arguments.
- Immediately after the state change, the harness sends the text in the input as a user message.
  *Why:* the human answers and fires the event with one key.
- When the state does not move, the text stays in the input untouched.
- When the destination has chat disabled, the text also stays.
- An empty or whitespace-only input sends no user message.
- The input text the key sends is the only user message the harness sends.
- While a message the key sent waits for its turn, the harness treats the turn as running.
  *Why:* a second press right after the first would skip a state.

### The `S7` selector

- The selector is a dialog that lists choices. In `S7` the selector offers the state's only
  transition, `human: done reflecting`, beside a switch to the other scope.
- When the harness refuses an event in `S7`, the selector opens again.
- While the selector shows, the selector owns the input, so chat is unavailable rather than
  discouraged.
- A dismissed selector reopens on the next typed input, which the selector swallows.

### Going to the owning session

- When the current session owns the open iteration, the refusal of `human: go to owner` is a warning
  notification.
- When the current scope holds no open iteration, the refusal of `human: go to owner` is an error
  notification.

## Turning the workflow off

### Context

In situations where the workflow might get in the way of the human, we want a quick way to turn it
off and on again.

### Rules

- `/workflow disable` turns every feature of the harness off, so that the host behaves exactly as
  without the harness. The agent gets back exactly the tools the human configured.
- `/workflow enable` turns the workflow back on.
- `/workflow disable` and `/workflow enable` work in every state and in repair mode.
- When the human turns the workflow off or on, the harness tells the human and the agent in one
  line.
- That line enters the transcript and the model context.
- `/workflow disable` and `/workflow enable` leave both plans, both open iterations and the
  sessions' states exactly as they are.
- Both commands affect only the host process where the human uses them, and the harness persists
  nothing about them.
- While the workflow is off, `/workflow enable` is the only workflow command that acts. The harness
  answers every other workflow command with an error.
- The harness never turns the workflow off on its own, except in the kinds of session that the file
  of the harness implementation names.

## Message types

### Rules

- A user message is only ever text the human typed and submitted, exactly as written, with nothing
  added.
- Everything the harness says, other than a notification, is a message of the harness's own, the
  transition message included.

## The badge

### Rules

- The harness shows the state as a badge.
- The badge shows the state's name, which `workflow.md` states, in parentheses after the number:
  `S1 (ALIGN)`.
- The name is bold and colour-coded, and the colours differ between the states so that the current
  state pops out.
- Repair mode and a blocked session are errors and take their own colour. A blocked session is
  colour only, with no marker character.
- The badge costs no extra line.
- The badge shows the current scope's state. The badge marks the workflow scope in words:
  `S3 (PLAN · WORKFLOW)`.
- The project scope stays unmarked.
  *Why:* the project scope is the default, and the marker exists to keep the human out of the
  wrong tree.
- In repair mode, the badge shows `REPAIR` instead of the state, with no scope marker.
  *Why:* repair is not scope-specific.
