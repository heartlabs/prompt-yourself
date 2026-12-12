# Workflow

## Context

The workflow is a state machine that always tells the agent where the agent is and what the agent
can touch there. The machine enables or disables the tools of each state accordingly.

The workflow exists for two problems:

1. **The human's discipline.** It is easy to give in to "vibe coding" for the quick dopamine hit and
   lose track of what is being built. The gates force a regular reflection on how it is going and
   on what the intent still is.
2. **The agent's bounds.** Any coding agent has a common failure mode: it starts working on work
   that is not ready, or that nobody asked for. The gates make it clear what is expected in a given
   state. For example write tools are disabled in the state dedicated to alignment and limited to the spec set in the state dedicated to specification.

The machine runs in one of two scopes, `project` or `workflow`. This file states the machine and the
two scopes it runs in.

*See also:* [Glossary](./glossary.md)

*See also:* [Spec of specs](./spec.md)

## States

### About

The section of each state uses the following notation.

- **Owner** — who drives the state, to convey the state's intent. *Human*: the human works and the
  agent answers when asked. *Agent*: the agent works and moves the machine itself. *Both*: free
  conversation, and the human moves the machine.
- **Gates** (`G1`–`G8`) — each gate names the transitions it guards; one gate may guard several rows, and
  each row names one gate.
- **Events** — a row's event is written `<actor>: <name>`, with the actor `human` or `agent`. An
  event names a decision rather than a destination, so two rows may carry the same event.
  `pi-plugin.md` states the trigger that fires each event.

### Rules

- **Transitions** — a session MUST change state only along a row of the table of the state the
  session is in. TODO: exceptions are machine wide events like scope changes, repair mode, abandon iteration - make that clearer! An event that behaves the same in every state needs no row. `human: abandon` and
  both scope switches are machine-wide: they take no row. `S8` refuses all three, and `Iterations`
  and `Scopes` state when else the workflow refuses each one. A state that refuses its own event says so below
  its table. The machine never infers intent: a message
  the machine does not route moves nothing. An interrupt moves nothing either, and the next message
  is a message like any other.
- **Refusals** — a refused event MUST change nothing, on disk or in the state. Each state lists its
  refusals below its table, naming the event and the reason.

### S1 ALIGN

#### Context

**Purpose** — Reach a shared understanding of the intent before anything is written, so that no
solution answers a misunderstood problem. The machine starts here, and every iteration and every
quick pass that ends comes back here.

**Owner** — Both. The agent asks and reports; the human moves the machine.

#### Rules

- The agent MAY ask questions, read the repository, propose options, voice uncertainty and report
  status.
- The agent MUST NOT modify any file, including a spec.
- The agent SHOULD restate the intent and name the assumptions behind the restatement.
  *Why:* an agreed restatement is the only evidence that the problem is understood.
- The agent SHOULD keep asking until the intent admits only one reading.
  *Why:* a guessed reading becomes a requirement nobody agreed.
- The agent SHOULD announce that the intent admits only one reading.
  *Why:* the human moves the machine on the agent's word, and a silent agent leaves them guessing.

| event | gate | effect |
|---|---|---|
| `human: proceed` | `G1` | moves to `S2` |
| `human: quick pass` | `G2` | moves to `S5` |

**Refusals**

- `human: proceed` for a blocked session: another session owns the scope's open iteration.
- any agent event: the agent has no gate here.

### S2 SPEC

#### Context

**Purpose** — The spec set holds the human's expectations and requirements and is the source of
truth for them. The spec set is the only part of this prototype that survives the throw-away code. Working
on the spec is working on the problem: an agreed spec change is the signal that the technical
details can be decided.

An open iteration re-enters `S2` when the plan is stuck: a plan gets stuck on a gap in the spec or
on an alignment issue.

**Owner** — Both. The agent writes the spec; the human moves the machine.

#### Rules

- The agent MAY modify any `.md` file directly under the current scope's `specs/`, create one, and
  read anything.
- The agent MUST NOT delete a spec.
- The agent MUST NOT modify a file outside `specs/`.
- The agent complies with every requirement of the spec of specs for every edit.
- The agent SHOULD write only what the human agreed.
  *Why:* the spec records the human's decisions, not the agent's.
- The agent SHOULD ask instead of deciding a detail on the human's behalf.
  *Why:* a decision the agent takes alone enters the spec as a requirement nobody agreed.
- The agent SHOULD NOT state how the code works.
  *Why:* how the code works is the plan's to decide, and the spec outlives the code.
- The human MAY modify a spec by hand: the spec is the only artifact that the human and the
  agent both modify.
- The agent SHOULD check for a hand edit at the start of every turn.
  *Why:* `S2` is the only state where the human and the agent both modify the same files. A missed
  edit means the agent works from a stale spec.
- On arrival by `agent: plan stuck`, the agent SHOULD explain why the plan is stuck before modifying
  any spec. The agent SHOULD then ask the human for help with alignment and spec fixes.
  *Why:* the human decides how the gap closes, not the agent.

| event | gate | effect |
|---|---|---|
| `human: proceed` | `G3` | moves to `S3` |

**Refusals**

- `human: quick pass`: there is no quick pass out of `S2`.
- any agent event: the agent has no gate here.

### S3 PLAN

#### Context

**Purpose** — Turn the approved spec change into unambiguous technical steps. The plan keeps the agent
focused on the spec changes and on nothing else, at the quality the spec asks for. The archive
keeps it as context for a later iteration, if needed. The plan is written by the agent for the agent: the
human does not review the plan.

**Owner** — Agent.

#### Rules

- The agent MAY modify the current scope's `PLAN.md` and read anything.
- The agent MUST NOT modify any other file.
- The agent SHOULD plan the current iteration only.
  *Why:* the main purpose of the plan is to help the agent focus on the current iteration alone.
- The plan SHOULD state steps that are concrete and verifiable.
  *Why:* the agent can then verify that it keeps to the plan as intended, and change course in time.
- The agent SHOULD NOT plan beyond the spec set.
  *Why:* a plan that needs more than the spec set allows has found a spec gap.
- For steps that later decisions depend on, the plan SHOULD say what each outcome implies.
  *Why:* an outcome nobody can read changes no decision.
- The plan SHOULD define the quality checks the change must pass. An unstated quality check is a
  claim nobody verified.
- `G4` is the agent's gate and no one else's. The gate slows the agent down and makes the agent
  think.

| event | gate | effect |
|---|---|---|
| `agent: plan ready` | `G4` | moves to `S4`: the plan is unambiguous |
| `agent: plan stuck` | `G4` | moves to `S2`; the plan stays on disk and the iteration stays open |

**Refusals**

- `agent: plan wrong` and `agent: work done`: only transitions to `S2` and `S4` leave `S3`.
- `human: proceed` and `human: quick pass`: the human has no gate here.

### S4 IMPLEMENT

#### Context

**Purpose** — Do the planned work and prove it passes the agent tests, without going beyond the plan.

**Owner** — Agent.

#### Rules

- The agent MAY modify any file of the current scope, run
  shell commands and run tests.
- The agent SHOULD NOT modify any file of the other scope.
  *Why:* the two scopes are separate tracks, and an edit across the boundary changes a scope whose
  state the session does not hold.
- The agent SHOULD follow the plan.
  *Why:* otherwise the work from `S3` would have been meaningless.
- The agent SHOULD NOT modify any spec. The agent SHOULD NOT add or clean up what the plan does not
  contain.
  *Why:* the plan exists to prevent unplanned work in the first place.
- Before moving to `S6`, the agent SHOULD run the tests and pass every quality check the plan names.
  A quality check left unrun is work reported as done.
- The agent SHOULD report what changed, how it was verified and what was not run.
  *Why:* the human tests what the agent reports, so an unreported gap is untested work.
- When the agent cannot follow the plan or a new finding invalidates the plan, the agent SHOULD move to
  `S3`.
  A plan the agent cannot follow is what needs fixing.

| event | gate | effect |
|---|---|---|
| `agent: work done` | `G5` | moves to `S6` |
| `agent: plan wrong` | `G5` | moves to `S3` in the same turn on the same iteration; the agent revises the plan rather than abandoning it |

**Refusals**

- `agent: plan wrong` during a quick pass: a quick pass holds no plan. A change that needs a plan
  goes through `S1` as a full iteration.
- `agent: plan ready` and `agent: plan stuck`: only transitions to `S3` and `S6` leave `S4`.
- `human: proceed` and `human: quick pass`: the human has no gate here.

### S5 QUICK

#### Context

**Purpose** — A quick pass for small fixes that do not change the spec: no ceremony for a typo
or a cosmetic bug.

**Owner** — Both.

#### Rules

- The agent MAY chat and read the repository.
- A quick pass blocks no session.
- A session in a quick pass is never a blocked session.
- The agent MUST NOT modify any file: a quick pass produces no artifact.
- Before implementation starts, the agent SHOULD confirm that the change is small and agreed.
  *Why:* a quick pass that grows is a feature nobody planned.
- When the change needs a spec or plan change, the agent SHOULD hand the decision back to the
  human.
  *Why:* a quick pass that changes the spec has already left the quick pass.

| event | gate | effect |
|---|---|---|
| `human: proceed` | `G6` | moves to `S4`, with the agreed change standing in for the plan, and nothing written on the way |

**Refusals**

- `human: quick pass`: the session is already in a quick pass.
- any agent event: only the human moves a quick pass.

### S6 TEST

#### Context

**Purpose** — Make the human look at the result instead of trusting the agent's tests. This catches
the case where everything passes and the behaviour is still wrong. Chat stays available, so the
human can ask how to test what was built.

**Owner** — Human.

#### Rules

- The agent MAY answer questions, explain the change, point at where to look, and, if
  asked, read code.
- The agent MUST NOT modify files.
- The agent SHOULD NOT fix things proactively or start new work.
  *Why:* `S6` is the human's test of the result, and new work changes what the human tests.

| event | gate | effect |
|---|---|---|
| `human: proceed` | `G7` | moves to `S7` |
| `human: quick pass` | `G7` | moves to `S5` |

**Refusals**

- any agent event: no agent transition leaves `S6`.

### S7 NOTES

#### Context

**Purpose** — Have the human reflect on the iteration — on what was built and on how the workflow
felt — before moving on. The notes are the human's own; nothing reads the notes.

**Owner** — Human. No chat: the state takes a decision, not a message.

#### Rules

- The agent MUST NOT act in `S7`: the state asks the agent nothing.
- `S7` routes no chat: the `G8` event is its only transition.

| event | gate | effect |
|---|---|---|
| `human: back to aligning` | `G8` | moves to this scope's `S1` |

**Refusals**

- dismissing the selector: the human chooses nothing, and the session stays in `S7`.
- `human: proceed`: it moves nothing, and `S7` offers the decision again.
- `human: quick pass` and any agent event: neither is a transition out of `S7`.

### S8 REPAIR

#### Context

**Purpose** — Get the workflow working again when the workflow cannot move forward on its own.
`S8` fixes the workflow's implementation, or fixes the workflow's stored data by hand. Not a place to
work: the failsafe.

**Owner** — Both. A free session: chat and edits alternate freely.

#### Rules

- The harness enters `S8` through repair mode only.
- The agent MAY modify any file, run any shell command and use any tool the session has.
- The agent SHOULD NOT use `S8` to work on the project.
  *Why:* `S8` skips every gate, so project work there escapes the workflow.
- Before modifying anything, the agent SHOULD align with the human on the repair.
  *Why:* with full access and no gate, the human's tight loop is the only check left.
- The agent SHOULD NOT go beyond the agreed repair.
  *Why:* a repair that grows is unplanned work without a gate.
- Before reporting the repair as done, the agent SHOULD delete every tool it added in `S8`.
  *Why:* a tool left behind changes what the next session can do.
- The agent SHOULD report what it changed in `S8`.
  *Why:* the fix takes effect at the next restart, so an unreported change reaches the human as a
  surprise.
- No event moves the session out of `S8`: the state has no exit, so it has no transition table.

**Refusals**

- every event, `human: abandon` included: refused.

## Iterations

### Context

Every session in the project shares one workflow, made of two scopes. **Assumption:** every session
is started in the project folder; a session started elsewhere is not covered by this spec.

There is no heartbeat and no unlock event: a scope's open iteration is the only thing the sessions share.
**Assumption:** a second session on the same folder shares the files and needs no further protocol.

Nothing protects two sessions from editing the same file, in one scope or across the boundary. The
open iteration protects its artifacts, not the working tree: the spec in flight, `PLAN.md`, the
archive and the human's hand-test of a planned change.

An iteration is what keeps two sessions out of each other's way.

### About

Four words carry the relations in this file. **Own** — whose it is, or who is answerable for it. A
session owns the open iteration, and a state's owner is the human, the agent or both. **Hold** — where it
is and how many: a scope holds iterations, and an iteration holds a plan and an id. **Open** — an iteration is open from its start until its end.
**Part of** — a quick pass is part of an iteration when entering `S7` or `human: abandon` ends that iteration.

A scope holds its iterations; the open one is owned by one session.

### Rules

- When a session enters `S2` in a scope that holds no open iteration, an iteration starts.
- When the owning session enters `S7` or fires `human: abandon`, the iteration ends.
- A scope switch pauses an open iteration: the iteration stays open.
- When an iteration ends, the harness archives the plan of the iteration.
- `human: abandon` ends the session's quick pass, or the open iteration the session owns, and moves
  the session to this scope's `S1`.
- When the session is in no quick pass and owns no open iteration in the scope, the workflow
  refuses `human: abandon`.
- On `human: abandon`, the harness marks the plan of the open iteration the session owns
  `> abandoned <date>`.
- When the owning session enters `S7`, the harness marks the plan of the iteration
  `> completed <date>`.
- An iteration holds one id. The session that started the iteration owns it.
- When the iteration starts, the scope allocates the iteration's id.
- An iteration holds exactly one plan.
- When the iteration starts, the harness MUST create `PLAN.md` from the template, with the heading
  `# Plan — iteration <id>`.
- A quick pass is no iteration: a quick pass holds no id and no plan.
- A quick pass starts on `human: quick pass`. When the session next enters `S1`, the quick pass
  ends.
- A quick pass started in `S6` is part of the open iteration the session owns, if the session
  owns one. Entering `S7` completes that
  iteration, and `human: abandon` abandons that iteration.
- A quick pass started in `S1` is part of no iteration. Entering `S7` or `human: abandon` ends no
  iteration.
- A session is always in exactly one state per scope.
- A session MAY work on one iteration after the other.
- Sessions in some states own no iteration.

## Scopes

### Context

A project is maintained in two tracks: the project itself, and the workflow that governs it. A
single command switches the session between the two, so the workflow is maintained in the same
session as the project. Each track is a **scope**: the project scope and the workflow scope.

A session works in one scope at a time, its current scope; the other scope is the one it is not in.

`workflow/` belongs to the workflow scope: the boundary between the two tracks is what the second
scope is for. Nothing enforces the boundary, because `S4` and `S8` have free shell access; the
boundary rests on `S4`'s rule, not on a sandbox.

### The two scopes

| scope | root |
|---|---|
| `project` | `.` |
| `workflow` | `workflow/` |

- The workflow scope holds every file under `workflow/`. The project scope holds every file under
  `.` outside `workflow/`.
- Every artifact path of a state is relative to the current scope's root. The artifact paths are the
  only thing a scope changes about the state machine.
- The workflow scope's root is a folder inside the project root. Nothing else is shared between the
  two scopes except the harness and the session.

### What a scope holds

- A scope holds at most one open iteration. A session MAY own an open iteration in each scope at the
  same time. `S4` in the project scope beside `S3` in the workflow scope is a legal pair.
- An iteration id never repeats inside the scope.

### A blocked session

- While another session owns the scope's open iteration, a session in `S1` is a blocked session.
- A session is blocked in one scope only: the other scope stays unblocked.

### Switching

Only one scope is current per session. The other scope remains as it stands in the background. A
switch makes the other scope current.

- A switch is available in every state but `S8` and moves no state.
- `human: work on the workflow` switches to the workflow scope and resumes the workflow scope as the
  scope stands.
- `human: work on the project` switches to the project scope and resumes the project scope as the
  scope stands.
- The workflow refuses a switch to the current scope: the session is already there.

## The rest of the spec set

*See also:* [Pi plugin](./pi-plugin.md)
