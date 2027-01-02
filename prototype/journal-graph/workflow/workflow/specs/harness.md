# Harness

## About

The (agent) harness is the instance that controls the agent and enforces and supports the workflow.
Where the keyword `MUST` or `MUST NOT` speaks of the system, the harness is that system.
This file sits between the abstract workflow definition and its concrete implementations as a pi
plugin and a Claude plugin. That separation keeps the concerns of the spec set clean and stops the
API and the specific terms of either from leaking through the whole spec. It also keeps the door
open for future implementations for other coding agents.

No rule in this file refers to pi, to Claude Code or to any detail of their API or functionality.
The file is written independently of the specific agent that implements it. It is concerned with
the management of an AI agent and its sessions, context, custom tools, permissions and the like.

Each coding agent limits what its harness implementation can do. Exceptions to the rules of this
file therefore stand in the file of the harness implementation.

*See also:* [Workflow](./workflow.md)

*See also:* [Interface](./interface.md)

*See also:* [Pi plugin](./pi-plugin.md)

*See also:* [Claude plugin](./claude-plugin.md)

## Persistence

### Context

Two sessions agree on who owns an iteration, across separate harness instances and separate
processes.

### Rules

- Every session in a scope sees the scope's open iteration and the session that owns it.
- Only the owning session changes the open iteration.
- All harnesses that govern the same project share the open iteration of each scope.
- A crash, a restart, a lost session and a scope switch
  leave the open iteration open.
- The open iteration of each scope and its owner survive the end of the harness. Both also survive
  a restart of the harness or of the device.
- A session's current scope and the session's state in each scope survive a restart of the harness
  and a restart of the device.

## What the agent sees

### Rules

- The harness injects a dedicated section, the state section, into the model context for every model
  request.
- The section tells the agent the current state, what that state allows and when to move to the next
  state.
- The section names the current scope, its root and its spec sets, and the other scope with its state
  and iteration.
- The `workflow_state` tool returns the same information as the state section.
- Every harness implements the tools of this file under the names this file gives them.

## A focused model context

### Context

A long conversation costs money and attention. A provider bills the unchanged beginning of a model
request at a fraction of the price. The system prompt and the tools stand at that beginning, so a
change there makes the model read the whole conversation again at full price.

The build phase makes the most model requests. By then, the plan and the specs hold what the
discussion before them settled, and the discussion itself only distracts.

### Rules

- No event changes the system prompt or the tools the agent sees.
- A disabled tool stays visible to the agent, and the harness refuses every call of the tool.
- To reset the model context, the harness removes the conversation so far from the model context.
- In place of the removed conversation, the harness puts the plan and every change to the scope's
  spec sets since the iteration started.
- A reset of the model context leaves the transcript unchanged.

## Event input

### Rules

- While a turn runs, the harness ignores every human event except `human: repair`.
  *Why:* the human fires an event after the turn ends, when the agent no longer acts.
- When a human event moves a scope's state to `S2`, `S3` or `S4Q`, the harness starts a turn.
  *Why:* the next step in those states is the agent's work.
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
| `human: go to owner` | takes the human to the session that owns the current scope's open iteration |
| `human: repair` | enters repair mode |
| `harness: repair` | enters repair mode |

### Rules

- Only one scope is current per session. The other scope stays as it stands in the background.
- A scope switch resumes the new current scope in the state the session holds there.
- The harness refuses a scope switch to the current scope.
  *Why:* the session is already there.
- When the current scope holds no open iteration, the harness refuses `human: go to owner`.
- When the current session owns the open iteration, the harness refuses `human: go to owner`.
- When a session of another harness owns the open iteration, the harness refuses
  `human: go to owner`. The refusal names the other harness.
- In repair mode, the harness refuses every event but `human: repair`.

## The transition message

### Rules

- For every accepted event of any event table, the harness announces the outcome to the human and
  to the agent.
- The announcement is the transition message: one line, naming the new state or mode and what to
  do, or not to do, there.
- The line enters the transcript and the model context.

## Notifications

### Rules

- A notification reaches the human only. The notification enters neither the transcript nor the
  model context.
- An agent action never triggers a notification.

## Shell approval

### Context

Full shell access is also full write access: a command the agent can run can change any file the
agent can reach. A state that disables the write tools therefore loses the shell too. Some work
still
needs a command that only reads. The human's approval is the enforcement for every command that is
not known to only read.

### Rules

- The harness's shell tool is free only in `S4`, in `S4Q` and in repair mode, which have full write
  access. In every other state the shell needs approval: the human approves a command before the
  harness runs the command.
- The harness MAY run a command without that approval when program code, not a model, classifies the
  command as read-only.
- A tool is read-only only when the harness or the tool's provider declares the tool read-only.
  Where the shell needs approval, the harness disables every other tool, except to modify the files
  the state allows.
- The harness's native read-only tools, for example `grep`, `find` and `ls`, are available wherever
  the shell needs approval.
- The agent names the exact shell command, what the command does, and why the command cannot modify
  anything outside what the state allows. The human approves or denies the request. After the
  human approves, the harness runs the command.
- The human approves or denies with a single key.
- The agent SHOULD use the request only for what the read-only tools cannot give.
  *Why:* the human has to understand the command before approving, and the agent cannot progress
  until the human decides.
  *Example:* a network request, or the list of running processes.
- The agent SHOULD NOT use the request to modify files.
  *Why:* modifying files is what the approval exists to prevent.
- Before asking, the agent SHOULD finish the main part of the turn's work. The human then knows an
  answer follows shortly after approving.

## Repair mode

### Context

Repair mode is the failsafe for every situation the workflow does not handle. Such a situation is a
bug in the workflow's implementation, or stored workflow data the workflow cannot move forward on
its own.
Examples:

- an open iteration whose owning session is lost
- an open iteration the harness cannot read
- a failure to persist an open iteration
- an archive name that is already taken
- a plan or an archived file that git tracks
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
- The rules of `S4` about a private detail apply in repair mode.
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
