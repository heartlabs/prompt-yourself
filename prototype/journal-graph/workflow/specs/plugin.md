# Plugin

## Context

The machine of states is in `workflow.md`, and the slash commands are in `commands.md`. This file
states what the plugin does around that machine: the iteration record, the section the plugin
injects into the model context, the shell the plugin gates, and the badge the plugin shows.

## The iteration record

#### Context

Two sessions must agree on who owns an iteration without reading each other's memory. The state is a
file because a file is the only thing a second process can read. A session's own state is the other
half: it is the only state that exists while no iteration is open.

#### Rules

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

## Shell access

#### Rules

- The shell is free only in `S4` and `S8`. Everywhere else the agent has
  `bash_approved(command, purpose, why_safe)`. The agent names the exact shell command, says what it
  does, and says why it cannot modify anything out of scope. The human approves or denies with one
  keypress.
- The read-only tools `grep`, `find` and `ls` are active wherever the shell is gated, and grant
  nothing `read` does not allow.
- **Asking is a last resort.** The agent SHOULD NOT call `bash_approved` for what `read`, `grep`,
  `find` or `ls` can produce. The tool exists for what is not on disk: an `npm` run, a `curl`
  request, the state of running processes.
- **Approval ends the work rather than starting it.** The agent does everything that does not
  depend on the output first. Approving then produces an answer instead of starting the real work.
  Afterwards the agent carries on in the same turn.
- The agent SHOULD NOT use `bash_approved` to bypass the purpose of the current state: wait until you advance to a state with shell access.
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

## A lost iteration record file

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

## Reloading

- A code change needs `/reload` or a restart, and the badge appears once the workflow is enabled. A
  reload resumes the state from the session record and the iteration records, so a reload costs a
  turn, not an iteration.

*See also:* [Workflow](./workflow.md)

*See also:* [Slash commands](./commands.md)
