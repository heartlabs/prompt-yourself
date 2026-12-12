# Harness

## About

The (agent) harness is the instance that controls the agent and enforces and supports the workflow. This file sits between the abstract workflow definition and its concrete implementation as a pi plugin. That separation keeps the concerns of the spec set clean and stops pi's API and its specific terms from leaking through the whole spec. It also keeps the door open for future implementations for other coding agents.

No rule in this file refers to pi or to any detail of its API or functionality. The file is written independently of the specific agent that implements it. It is concerned with the management of an AI agent and its sessions, context, custom tools, permissions and the like. Tool names this file defines are harness-level: every harness implements them under these names.

*See also:* [Workflow](./workflow.md)

*See also:* [Pi plugin](./pi-plugin.md)

## Persistence

### Context

Two sessions must agree on who owns an iteration, across separate harness instances and separate
processes. The agreement must survive the termination or restart of the harness, and a restart of
the device it runs on.

### Rules

- Every session in a scope sees the scope's open iteration and the session that owns it.
- Only the owning session changes the open iteration.
- Only the workflow ends an open iteration. A crash, a restart, a lost session and a scope switch
  leave the open iteration open.
- A session's current scope and the session's state in each scope survive a restart of the harness.
- Whether a session is in a quick pass in each scope survives a restart of the harness.

## What the agent sees

### Rules

- The harness injects a dedicated section, the state section, into the model context for every model request.
- The section tells the agent the current state, what that state allows and when to move to the next
  state.
- The section names the current scope, its root and the other scope with its state and iteration.
- The agent MAY retrieve the same information explicitly via the `workflow_state` tool.

## Event input

### Rules

- While a turn runs, the harness ignores human events. The human sends such events after the turn
  ends. This rule covers the workflow's state machine, not other triggers.
- When a human event changes no state, the harness sends a notification to the human.
- The agent fires an event through the `workflow_advance` tool. The tool takes a destination state,
  while the event names a decision: the harness maps one to the other.
- When an agent event changes no state, the harness returns an error response to the agent on the
  tool call.
- The error response states in detail what failed and why, and names suggested next steps.

## The transition message

### Rules

- The harness announces the new state to the human and to the agent for every accepted event that
  changes state.
- The announcement is the transition message: one line, naming the new state and what to do, or not
  to do, there.
- The line enters the transcript and the model context.

## Notifications

### Rules

- A notification reaches the human only: the notification enters neither the transcript nor the model
  context.
- The harness sends a notification once, at the moment the condition appears, and not again while
  the condition holds.
- An agent action never triggers a notification.

## The write gate

### Context

Full shell access is also full write access: a command the agent can run can change any file the
agent can reach. A state that disables the write tools therefore loses the shell too. Some work still
needs a command that only reads. The human's approval is the enforcement: the harness runs no
command the human has not approved.

### Rules

- The harness's shell tool is free only in `S4` and `S8`, the states with full write access. Every
  other state gives the agent an approval-gated shell tool called `bash_approved`.
- The harness's native read-only tools, for example `grep`, `find` and `ls`, are available wherever
  `bash_approved` is.
- The agent names the exact shell command, what the command does, and why the command cannot modify
  anything outside what the state allows. The human approves or denies the request. After the
  human approves, the harness runs the command.
- The human approves or denies with a single key.
- The agent SHOULD use the request only for what the read-only tools cannot give. A network request
  and the list of running processes are examples.
  *Why:* the human has to understand the command before approving, and the agent cannot progress
  until the human decides.
- The agent SHOULD NOT use the request to modify files: modifying files is what the gate exists to
  prevent.
- Before asking, the agent SHOULD finish the main part of the turn's work. The human then knows an
  answer follows shortly after approving.

## Repair mode

### Context

Repair mode is the failsafe for every situation the workflow does not handle. Such a situation is a
bug in the workflow's implementation, or stored workflow data the workflow cannot move forward on its own.
Examples:

- an open iteration whose owning session is lost
- an open iteration the harness cannot read
- a failure to persist an open iteration
- an archive name that is already taken
- a session in `S2` or `S3` while another session owns the scope's open iteration

The harness hands such a situation to the human instead of handling each case in code. Premature
programmatic error handling creates complex edge cases, and the human fixes the underlying issue as
the issue actually comes up.

### Rules

- When the harness finds a session or a scope's open iteration in a condition the harness
  cannot interpret, the harness enters repair mode immediately.
- The harness provides a command that enters repair mode from any state at any time.
- Repair mode moves the session to `S8`. Entering repair mode changes neither scope's state nor any
  open iteration.
- The harness keeps repair mode in memory, per harness process. A restart ends repair mode.
  *Why:* a durable marker adds complexity that may fail by itself and lock everyone out.

*See also:* [Workflow](./workflow.md)
