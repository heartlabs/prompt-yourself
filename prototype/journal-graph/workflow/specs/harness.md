# Harness

## Context

The machine is in `workflow.md`. This file is what a host must provide to run the machine. The host
injects the state the agent reads, and keeps the record that holds two sessions apart. The host gates
the tools of each state and announces every state change. The host also enters a mode when it cannot
explain what it sees.

Nothing here relies on a pi feature. The harness's own tools carry the same two names in every
implementation. The tools a host already provides stay with the host. A sentence that needs a host's
nouns belongs in `pi-plugin.md`, and a sentence that needs no host at all belongs in `workflow.md`.

*See also:* [Workflow](./workflow.md)

*See also:* [Pi plugin](./pi-plugin.md)

## The record

### Context

Two sessions must agree on who owns an iteration without reading each other's memory. A file is the
only thing a second process can read. A session's own state is the other half: it is the only state
that exists while no iteration is open.

### Rules

- The harness writes the record when an iteration starts, and clears the record when the iteration
  ends.
- Nothing else clears the record: exit, crash, kill, turning the workflow off and a scope switch all
  leave the iteration frozen rather than freed.
- The record names the iteration's id, the owning session, that session's state and the start, so
  another session can switch to it.
- The owning session writes the record; every session in the scope reads the record.
- One record exists per scope. `artifacts.md` holds the name and the path.
- A session's own state lives in the harness's session record, one state per scope.
- A session closed from another session leaves a `closed` tombstone in the record of the scope where
  the closing happened.

### A lost record

- In `S2` and `S3` the state proves the iteration, so the harness re-creates the record with the next
  id and nothing on disk moves.
- In `S1` nothing proves the iteration. A record there is a paused iteration, lost the same way. The
  harness notifies the human. The next event that starts an iteration starts a new one, and the plan
  stays unmarked until that iteration archives it.
- In `S4`–`S6` nothing distinguishes the two cases either: a session with no record there is in a
  quick pass. Nothing tells such a session from one whose record disappears. The iteration is gone.
  The session continues as a quick pass. From then on `agent: plan wrong` is refused, `S7` marks
  nothing, and the plan stays unmarked until the next iteration archives it.
- Losing one scope's record says nothing about the other. This is the only way an iteration
  disappears without a trace, and the reason nothing else creates a record. Every other record has an
  iteration behind it.

## What the agent sees

### Rules

- The harness injects a dedicated section into the model context for every model request.
- The section tells the agent the current state and what that state allows.
- Where the record is this session's, the state the record holds is the truth for that scope.
- Where the record belongs to another session, the session's remembered state is the truth. Killing
  the terminal in `S3` and resuming later continues in `S3`.
- The section names the current scope, its root, the artifact paths of the current state, and the
  other scope with its state and iteration.
- A read-only report of the truth exists in every state and in repair mode, as the `workflow_state`
  tool.
- The report names the state, the scope, the open iteration's id and its purpose, one line per scope.
- The report also names the permissions, the valid events and the owner.
- While the machine is not governing the session, the report says so and names the scope and the
  state the session would resume in.
- When anything looks inconsistent, the report is how the agent finds out what is true.

## The transition message

### Rules

- Every accepted event that changes state announces the new state to the human and to the agent.
- The announcement is one line, and the line names the new state and what to do, or not to do,
  there.
- The line enters the transcript and the model context.
- The line starts a turn where the destination expects the agent to act now, and starts none
  anywhere else.
- While a turn runs, the harness refuses an event from the human and aborts nothing: the human waits.
- An abandonment and a scope switch abort the running turn first, and take effect after that.
- A refused event announces nothing.
- An event that changes no state announces one line and starts no turn.

*See also:* [Workflow — two scopes](./workflow-scopes.md)

*See also:* [Artifacts](./artifacts.md)

## Notifications

### Rules

- A notification reaches the human only: the notification enters neither the transcript nor the model
  context.
- The harness sends a notification once, at the moment the condition appears, and not again while
  the condition holds.
- An event the agent fires inside a turn sends none: the output of the turn is what the human reads.

## The write gate

### Context

Full shell access is also full write access: a command the agent can run can change any file the
agent can reach. A state that disables the write tools therefore loses the shell too. Some work still
needs a command that only reads.

### Rules

- The shell is free only in `S4` and `S8`. Everywhere else the agent has the read-only request,
  the `bash_approved` tool.
- The agent names the exact shell command, what the command does, and why the command cannot modify
  anything out of scope. The human approves or denies the request, and the command runs only after an
  approval.
- The agent SHOULD use the request only for what the read-only tools cannot give. Examples are a
  package install, a network request and the state of running processes.
  *Why:* the human has to understand the command before approving, and the agent cannot progress
  until the human decides.
- The agent SHOULD NOT use the request to write files: writing is what the gate exists to prevent.
- The agent SHOULD finish the main part of the turn's work before asking, so the human knows an
  answer follows shortly after approving.

## Repair mode

### Rules

- When the harness cannot explain what it sees, the harness enters repair mode.
- The conditions are a session in `S2` or `S3` while that scope's record names another session, and a
  record naming `S7` or `S8`.
- The conditions also are an archive plan that already exists when a plan would move there.
- The conditions also include a failing plan move or a failing template write.
- The harness guesses around none of these conditions.
- A missing record is not a bug: see A lost record.
- The human has an entry that needs no condition.
- The human wants repair mode precisely when the harness does not notice that something is wrong.
- The mode is the same, with the same `S8` permissions, no record written and the same exit. Only the
  reason differs.
- The harness enters repair mode in the session that sees the inconsistency, and locks that session to
  `S8`.
- Other sessions are not told and keep running. Repair mode is memory-only, because a project-wide
  lock would need a durable marker that could lock everyone out.
- Repair mode is per session, not per scope.
- The harness judges repair mode on whatever the session holds in either scope.
- The harness leaves both scopes' recorded states untouched. After the restart the session resumes in
  the scope that is current, in the state each scope holds.
- The mode exists only in the running process. A restart clears repair mode, which makes a fix take
  effect. If the inconsistency survives, the mode returns.
- The harness notifies the human with the record's path, and never deletes the record.
  *Why:* the record is the evidence of the bug.

*See also:* [Workflow](./workflow.md)
