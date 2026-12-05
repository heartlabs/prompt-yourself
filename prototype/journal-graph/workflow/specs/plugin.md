# Plugin

## Context

The machine of states is in `workflow.md`, and the slash commands are in `commands.md`. This file
states what the plugin does around that machine: the iteration record, the section the plugin
injects into the model context, the shell the plugin gates, and the badge the plugin shows.

## The iteration record

### Context

Two sessions must agree on who owns an iteration without reading each other's memory. The state is a
file because a file is the only thing a second process can read. A session's own state is the other
half: it is the only state that exists while no iteration is open.

### Rules

- The plugin MUST write the record when an iteration starts and clear it when the iteration ends.
  Nothing else clears it: exit, crash, kill, `/workflow disable`, a scope switch and a headless run
  leave it in place, so a dormant iteration is frozen, not freed.
- The record names the iteration's id, the owning session, that session's state and the start.
- The owning session writes the record. Every session in the scope reads it.
- One record exists per scope. `artifacts.md` holds its name and path.
- A session's own state lives as an entry in pi's session file, one state per scope, and the
  plugin keeps no file of its own for it.
- The record names the owning session's file, so another session can switch to it.
- `closed` tombstones live in the record of the scope whose `S6` dialog did the closing.

### A lost iteration record file

- In `S2` and `S3` the state proves the iteration, so the plugin re-creates the record with the next
  id and nothing on disk moves.
- In `S1` nothing proves the iteration. A record there is a paused iteration, lost the same way.
  The plugin says so once, at the moment the plugin notices the loss. The next `/proceed` starts a
  new iteration, and the plan stays unmarked until that one archives it.
- In `S4`–`S6` nothing distinguishes the two cases either: a session with no record there is a
  quick pass. Nothing tells such a session from a session whose record disappears. The iteration is
  gone. The session continues as a quick pass, told once at the moment the plugin notices the loss.
  From then on `S4` → `S3` is refused, `S7` marks nothing, and the plan stays unmarked until the next
  iteration archives it.
- Losing one scope's record says nothing about the other. This is the only way an iteration
  disappears without a trace, and the reason nothing else creates a record. Every other record has
  an iteration behind it.

## What the agent sees

#### Rules
- The agent MUST know the current state, and what that state allows, for every model request: the
  plugin injects a dedicated section into the model context.
- Where the record is this session's, the state the record holds is the truth for that scope. Where
  the record belongs to another session, the session's remembered state is. Killing the terminal in
  `S3` and resuming later continues in `S3`.
- The section names the current scope, its root, the artifact paths of the current state, and the
  other scope with its state and iteration.
- `workflow_state` is a read-only tool, active in every state and in repair mode. The tool reports state,
  scope, the open iteration's id, purpose, permissions, valid slash commands and who owns the
  iteration, one line per scope. The `/workflow` slash command prints the same report. When anything
  looks inconsistent, this is how the agent finds out what is true, not the badge and not the human.
  While disabled the tool reports only that, the scope and the state it would resume in.

### Transition messages

- A slash command never reaches the model, so every state change that a slash command causes writes
  one line into the transcript. The line names the new state and what to do, or not to do, there.
- The line is a displayed custom message, not a user message. A missing transition message can
  therefore be seen while the workflow itself is being worked on.
- The split is a rule. A user message is only ever text the human typed and submitted, exactly as
  written, with nothing added. Everything the plugin says is a displayed custom message. The one
  exception is the editor text the `/proceed` key carries.
- The line starts a turn where the destination expects the agent to act now, and starts none
  anywhere else.
- **A scope switch starts no turn, whatever state the switch lands in.** *Why:* switching is the
  human moving to speak. A turn would get in front of the message they came to type, or ask them
  something they did not ask. So the switch writes one line and stops. For `S1`–`S4` the line says
  the session is in the `<scope>` scope, still in `<state>`, and the work on disk is unchanged.
  Continue the work when the human says to. For `S5`, `S6` and `S7` the line is the state's ordinary
  transition message. The agent's next turn is the human's next message, read with that state's own
  prompt. A paused `S2`–`S4` therefore waits for the human instead of resuming on its own.
- Agent-owned moves do not notify: `S3` → `S4`, `S4` → `S6`, `S3` → `S1` and `S4` → `S3` all happen
  inside a turn.
- A state-changing slash command is refused while a turn is running, and a typed message aborts
  nothing; the human waits or presses Esc. `/proceed n`, `/workflow improve` and `/workflow project`
  are the exceptions: each aborts the turn first. Because no turn runs during a move, the plugin
  always sends the transition message while no turn is running.

## Slash commands

- **`/proceed`** — the forward step at every human gate except `G8`, which the `S7` selector
  decides.
- **`/proceed q`** — leaves before the remaining gates. Each state's Transitions say whether it
  applies there.
- **`/proceed n`** — invalidates the pass. The session returns to `S1`, the scope's iteration
  record is released, and the plan is marked `abandoned` if the iteration wrote one. The effect is the
  same in every state, so no table lists it. Nothing in the other scope is touched. Answers with an
  error when the scope holds no iteration.
- **`/proceed s`** — switch to the session owning the current scope's iteration. The slash command
  is a noop with a warning when that is the current session, and an error when nothing is
  unfinished.
- **`/workflow`** — reports both scopes, like `workflow_state`.
- **`/workflow improve`** / **`/workflow project`** — switch scope (see the scopes file). Both are
  available in every state, from either scope, and both are rejected in `S8` and while the workflow
  is disabled.
- **`/workflow repair`** — forces repair mode from any state.
- **`/workflow enable`** / **`/workflow disable`** — the workflow switch.

### Short key
`/proceed` has a shortkey: `⌘P` (`super+p`), with `⌃⌥P` (`ctrl+alt+p`) registered
beside it as the fallback. This key has the same effect as typing `/proceed` without arguments. Additionally the text in the chat input is sent as a user message immediately after the state change. This allows the human to send a response and proceed to the next state within the same turn.
When the state does not move, the text stays in the editor untouched.
The text also stays when the target state has chat disabled (`S6` → `S7`). 
An empty or whitespace-only input sends no user message and is identical to typing `/proceed`. 

## Shell access
### Context
Full shell access is also full write access: a command the agent can run can change any file the
agent can reach. A state that disables the write tools therefore loses the shell too. Some work
still needs a command that only reads, and `bash_approved` covers that case.

### Rules

- The shell is free only in `S4` and `S8`. Everywhere else the agent has
  `bash_approved(command, purpose, why_safe)`. The agent names the exact shell command, says what it
  does, and says why it cannot modify anything out of scope. The human approves or denies with one
  keypress.
- The read-only tools `grep`, `find` and `ls` are active wherever `bash_approved` is available. The
  agent SHOULD use `bash_approved` only for what the read tools cannot give: an `npm` run, a `curl`
  request, the state of running processes. 
  *Why:* the human has to understand the command before
  approving, and the agent cannot progress until the human decides.
- The agent SHOULD NOT use `bash_approved` to write files: writing is what the gate exists to
  prevent.
- The agent SHOULD complete the main part of the turn's work before calling `bash_approved`, so the
  human knows an answer follows shortly after approving.
- A read-only tool the human configured stays the human's. The plugin does not take the tool away
  where the shell is free. `/workflow disable` restores exactly the set the human configured.

## Pi UX

The plugin shows the state via a badge on the editor's bottom border: right-aligned, flush with
the terminal edge, just below the input. Every state carries one disambiguating word next to the number. The words:
`S1 (ALIGN)`, `S2 (SPEC)`, `S3 (PLAN)`, `S4 (IMPLEMENT)`, `S5 (QUICK)`, `S6 (TEST)`,
`S7 (NOTES)`, `S8 (REPAIR)`. The word is bold and colour-coded: accent in `S1`–`S3` and `S5`, success
in `S4`, warning at `S6`. Repair mode and a block by another session are errors. Being blocked is
colour only, with no marker character. The badge costs no extra line.

A session that owns no iteration **in the current scope** is in a quick pass while in `S4`–`S6`, and
the badge says so:
`S4 (IMPLEMENT · NO ITERATION)`. The badge announces the absence in text rather than in another
colour. Outside
`S4`–`S6` having no iteration is normal and unmarked. Scope markers are in the scopes file.

## Repair mode

- When the plugin cannot explain what it sees, the plugin enters repair mode. The conditions: a
  session in `S2` or `S3` while that scope's record names another session. An iteration is certain
  there, because `S3` is reachable only with one. Also a record naming `S7` or `S8`. Also an
  `archive/PLAN-<id>.md` that already exists when a plan would move there, or a failing plan move or
  template write. The plugin guesses around none of these conditions.
- A *missing* record is not a bug (see A lost iteration record file).
- **`/workflow repair`** is the entry the human controls, and the only one that needs no
  condition. The human wants repair mode precisely when the plugin does not notice that something is
  wrong. The mode is the same, with the same `S8` permissions, no record written and the same exit;
  only the reason differs.
- Rather than guess, the plugin enters repair mode in the session that sees the inconsistency. That
  session is locked to `S8`, the plugin suspends record writing, and every state-changing slash
  command is rejected. Other sessions are not told and keep running. Repair mode is memory-only; a
  project-wide lock would need a durable marker that could lock everyone out.
- Repair mode is per session, not per scope. The plugin judges repair mode on whatever the session
  holds in either scope, and leaves both scopes' recorded states untouched. After the restart the
  session resumes in the scope that is current, in the state each scope holds.
- The mode exists only in the running pi process. Restarting clears repair mode, which makes a fix
  take effect. If the inconsistency survives, the mode returns. The notification prints the record
  file's path: delete that file, or use `/workflow disable`, which works from repair mode. Repair
  mode never deletes the record. *Why:* the record is the evidence of the bug.

## Headless modes

- `print` (`-p`) and `json` cannot show a dialog, so the workflow is off there: no state section, no
  tools, no iteration record, exactly as if the plugin were not installed. The plugin adds one line
  on stderr, once per process. This is session-wide, not per scope.
- `PI_WORKFLOW=1` turns the workflow on for that invocation. The gates that need a keypress still
  cannot be passed. `rpc` has dialogs, so the workflow governs there as usual.
- Being off means inert, not skipped: a headless run neither starts nor ends an iteration.

## Turning it off

- `/workflow disable` is the kill switch. The machine stops governing this session immediately, for
  both scopes: normal tools restored and badge cleared. The switch does nothing else. Both `PLAN.md`
  files, the record files and the session's states are left exactly as they are. `/workflow enable`
  and a restart therefore both return the session to the scope that is current, and each scope
  returns to the state that scope holds.
- Resilience comes from abstaining from the switch, and from repair mode catching what the plugin
  cannot explain. It does not come from a safer way of turning the workflow off. The plugin never
  disables itself.
- The switch affects only the session where the human types the switch. Nothing about the switch is
  persisted: `/reload` or a restart brings the workflow back, and removing `.pi/settings.json` turns
  it off for good.
- While the workflow is disabled, `/workflow enable` is the only slash command that acts; the rest
  are answered with an error. `/workflow` with no argument says that the workflow is disabled, and
  `workflow_state` reports the scope and the state it would resume in.

*See also:* [Workflow](./workflow.md)

*See also:* [Slash commands](./commands.md)
