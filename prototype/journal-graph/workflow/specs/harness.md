# Harness

## About

The (agent) harness is the instance that controls the agent and enforces and supports the workflow. This spec file serves as the layer between the abstract workflow definition and its concrete implementation as a pi plugin to help separating the concerns of the specification cleanly and not leaking pi's API and its specific terms throughout the whole spec. It also keeps the door open for future implementations for other coding agents.

This file does not contain any reference to pi or specifics about its API or functionality but is written independently from the specific agent that implements it. It is concerned with the management of an AI agent and its sessions, context, custom tools, permissions and the like.

*See also:* [Workflow](./workflow.md)

*See also:* [Pi plugin](./pi-plugin.md)

## The record

### Context

Two sessions must agree on who owns an iteration reliably between separate instances of the harness. It must also survive the termination or restart of the harness or a restart of the device it runs on. The system specified here uses custom iteration records and the harness-specific session records.

### Rules

- The iteration record is persisted on the file system.
- The harness writes the record when an iteration starts, and clears the record when the iteration
  ends.
- Nothing else clears the record: exit, crash, kill, turning the workflow off and a scope switch all
  leave the iteration frozen rather than freed.
- The owning session writes the record; every session in the scope reads the record.
- One record exists per scope. `artifacts.md` holds the name and the path.
- A session's own state lives in the harness's session record, one state per scope.
  **Why:** Not every state holds an iteration so iteration record alone is not sufficient.
- If an iteration record is corrupt or accidentally deleted enter repair mode immediately.

## What the agent sees

### Rules

- The harness injects a dedicated section into the model context for every model request.
- The section tells the agent the current state, what that state allows and when to transition to the next states.
- The section names the current scope, its root and the
  other scope with its state and iteration.
- When in doubt, the agent can also retrieve the same information explicitly via the `workflow_state`
  tool.

## The transition message

### Rules

- Every accepted event that changes state announces the new state to the human and to the agent.
- The announcement is one line, and the line names the new state and what to do, or not to do,
  there.
- The line enters the transcript and the model context.
- While a turn runs, the harness ignores human events. The human sends such events after the agent turn finished. This rule talks about events as input for the workflow's state machine only, not about eventual other input methods of the harness.

*See also:* [Artifacts](./artifacts.md)

## Notifications

### Rules

- A notification reaches the human only: the notification enters neither the transcript nor the model
  context.
- The harness sends a notification once, at the moment the condition appears, and not again while
  the condition holds.
- A human event that changes no state sends a notification to the user.
- An agent action never triggers a notification.
- An agent event that changes no state returns the agent an error response on the tool call.
- The error response states in detail what failed and why, and names suggested next steps.

## The write gate

### Context

Full shell access is also full write access: a command the agent can run can change any file the
agent can reach. A state that disables the write tools therefore loses the shell too. Some work still
needs a command that only reads.

### Rules

- The harness's proprietary shell tool is free only in states that permit full write access: `S4` and `S8`. Everywhere else the agent has a custom read-only shell tool called `bash_approved`.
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

- When the harness finds itself or its session or record in a corrupt or undefined state, the harness enters repair mode immediately.
  **Why:** rather than introducing complex edge cases for premature automatic programmatic error handling, involve the human in fixing the underlying issue that brought up the error in the first place as it actually comes up.
- Example conditions are 
  - a session in `S2` or `S3` while that scope's record names another session, and 
  - a record naming `S7` or `S8`.
  - an archive plan that already exists when a plan would move there.
  - a file system failure in writing the iteration record.
- The harness provides a command so the human can enter repair mode anytime from any state.
- The harness enters repair mode in the session that sees the inconsistency, and locks the current session temporarily to `S8`. The harness leaves both scopes' recorded states untouched. After a harness restart the session resumes in
  the scope that is current, in the state each scope holds.
- Repair mode is memory-only
  **Why:** a project-wide lock needs a durable marker. This would introduce further complexity that may fail by itself and lock everyone out.
- Repair mode is per harness instance and its running process, not per scope or session.

*See also:* [Workflow](./workflow.md)
