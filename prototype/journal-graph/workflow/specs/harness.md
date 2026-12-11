# Harness

## About

The (agent) harness is the instance that controls the agent and enforces and supports the workflow. This spec file serves as the layer between the abstract workflow definition and its concrete implementation as a pi plugin to help separating the concerns of the specification cleanly and not leaking pi's API and its specific terms throughout the whole spec. It also keeps the door open for future implementations for other coding agents.

This file does not contain any reference to pi or specifics about its API or functionality but is written independently from the specific agent that implements it. It is concerned with the management of an AI agent and its sessions, context, custom tools, permissions and the like. Tool names in this file are harness-level: every harness implements them under these names.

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
- An open iteration ends only where the workflow ends it. A crash, a restart, a lost session and a
  scope switch leave it open.
- A session's state and its current scope survive a restart of the harness.

## What the agent sees

### Rules

- The harness injects a dedicated section, the state section, into the model context for every model request.
- The section tells the agent the current state, what that state allows and when to transition to the next states.
- The section names the current scope, its root and the
  other scope with its state and iteration.
- When in doubt, the agent can also retrieve the same information explicitly via the `workflow_state`
  tool.

## Event input

### Rules

- While a turn runs, the harness ignores human events. The human sends such events after the agent
  turn finished. This rule covers the workflow's state machine, not other input methods.
- A human event that changes no state sends a notification to the user.
- An agent event that changes no state returns the agent an error response on the tool call.
- The error response states in detail what failed and why, and names suggested next steps.

## The transition message

### Rules

- Every accepted event that changes state announces the new state to the human and to the agent.
- The announcement is one line, and the line names the new state and what to do, or not to do,
  there.
- The line enters the transcript and the model context.

*See also:* [Artifacts](./artifacts.md)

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
needs a command that only reads.

### Rules

- The harness's proprietary shell tool is free only in states that permit full write access: `S4` and `S8`. Everywhere else the agent has a custom read-only shell tool called `bash_approved`.
- The harness' native read-only tools like e.g. `grep`, `find` and `ls` are available wherever `bash_approved` is available.
- The agent names the exact shell command, what the command does, and why the command cannot modify
  anything out of scope. The human approves or denies the request, and the command runs only after an
  approval.
- Both approval and denial is possible with a single keystroke.
- The agent SHOULD use the request only for what the read-only tools cannot give. Examples could be a network request or retrieving the state of running processes.
  *Why:* the human has to understand the command before approving, and the agent cannot progress
  until the human decides.
- The agent SHOULD NOT use the request to write files: writing is what the gate exists to prevent.
- The agent SHOULD finish the main part of the turn's work before asking, so the human knows an
  answer follows shortly after approving.

## Repair mode

### Rules

- When the harness finds a session or a scope's open iteration in a state it cannot interpret, the
  harness enters repair mode immediately.
  **Why:** rather than introducing complex edge cases for premature automatic programmatic error handling, involve the human in fixing the underlying issue that brought up the error in the first place as it actually comes up.
- Example conditions are
  - a session in `S2` or `S3` while another session owns the scope's open iteration.
  - a restart that resumes a session in `S7` or `S8`.
  - an archive plan that already exists when a plan would move there.
  - an open iteration the harness cannot read.
  - a failure to persist an open iteration.
- The harness provides a command so the human can enter repair mode anytime from any state.
- The harness enters repair mode in the session that sees the inconsistency, and locks the current session temporarily to `S8`. The harness leaves both scopes' states untouched. After a harness restart the session resumes in
  the scope that is current, in the state each scope holds.
- Repair mode is memory-only
  **Why:** a project-wide lock needs a durable marker. This would introduce further complexity that may fail by itself and lock everyone out.
- Repair mode is per harness instance and its running process, not per scope or session.

*See also:* [Workflow](./workflow.md)
