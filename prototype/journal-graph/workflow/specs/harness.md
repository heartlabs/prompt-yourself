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

## What the agent sees

### Rules

- The harness injects a dedicated section, the state section, into the model context for every model request.
- The section tells the agent the current state, what that state allows and when to move to the next
  state.
- The section names the current scope, its root and the other scope with its state and iteration.
- The agent MAY retrieve the same information explicitly via the `workflow_state` tool.

## Event input

### Rules

- While a turn runs, the harness ignores every human event except `human: repair`. The human sends
  such events after the turn ends.
- When a human event changes nothing, the harness sends a notification to the human.
- For every refused event, the harness gives a reason that names the failed criterion of the gate,
  or the missing row or condition.
- The agent fires an event through the `workflow_advance` tool. The tool takes a destination state,
  while the event names a decision: the harness maps one to the other.
- When an agent event changes nothing, the harness returns an error response to the agent on the
  tool call.
- The error response states in detail what failed and why, and names suggested next steps.

## Session events

### About

Session events act on the session: on its current scope, on repair mode, or on which session the
human works in. No session event moves a scope's state.

### Table

| event | effect |
|---|---|
| `human: work on the workflow` | makes the workflow scope current |
| `human: work on the project` | makes the project scope current |
| `human: go to owner` | moves the human to the session that owns the current scope's open iteration |
| `human: repair` | enters repair mode |
| `harness: repair` | enters repair mode |

### Rules

- Only one scope is current per session. The other scope stays as it stands in the background.
- A scope switch resumes the new current scope in the state the session holds there.
- The harness refuses a scope switch to the current scope: the session is already there.
- When the current scope holds no open iteration, the harness refuses `human: go to owner`.
- When the current session owns the open iteration, the harness refuses `human: go to owner`.
- In repair mode, the harness refuses every event but `human: repair`.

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

- The harness's shell tool is free only in `S4`, in `S4Q` and in repair mode, which have full write
  access. Every other state gives the agent an approval-gated shell tool called `bash_approved`.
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

- Repair mode is a mode of the session, not a state. While the session is in repair mode, the
  workflow of both scopes stands still.
- When the harness finds a session or a scope's open iteration in a condition the harness
  cannot interpret, the harness fires `harness: repair` immediately.
- The human MAY fire `human: repair` in any state at any time.
- Entering repair mode changes neither scope's state nor any open iteration.
- The harness keeps repair mode in memory, per harness process. A restart ends repair mode.
  *Why:* a durable marker adds complexity that may fail by itself and lock everyone out.
- When repair mode ends, the session resumes its current scope in the state the session holds there.
- In repair mode, the agent MAY modify any file, run any shell command and use any tool the session
  has.
- The agent SHOULD NOT use repair mode to work on the project.
  *Why:* repair mode skips every gate, so project work there escapes the workflow.
- Before modifying anything, the agent SHOULD align with the human on the repair.
  *Why:* with full access and no gate, the human's tight loop is the only check left.
- The agent SHOULD NOT go beyond the agreed repair.
  *Why:* a repair that grows is unplanned work without a gate.
- Before reporting the repair as done, the agent SHOULD delete every tool it added in repair mode.
  *Why:* a tool left behind changes what the next session can do.
- The agent SHOULD report what it changed in repair mode.
  *Why:* the fix takes effect at the next restart, so an unreported change reaches the human as a
  surprise.

*See also:* [Workflow](./workflow.md)
