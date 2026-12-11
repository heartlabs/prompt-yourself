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
   phase and write tools are disabled in brainstorming or specification phases.

The machine runs in one of two scopes, `project` or `workflow`. This file states the machine and the
two scopes it runs in.

*See also:* [Glossary](./glossary.md)

*See also:* [Spec of specs](./spec.md)

## States

Conventions used below:

- **Owner** — *Human*: the agent waits and only answers when asked. *Agent*: the agent acts and
  moves the machine itself. *Both*: free conversation, the human moves the machine.
- **Gates** (`G0`–`G8`) — each gate is a row of the preceding state's transition table, and the row
  says who MAY pass it.
- **Events** — a row's event is written `<actor>: <name>`, with the actor `human` or `agent`. An
  event names a decision rather than a destination, so two rows may carry the same event.
  `pi-plugin.md` states the instrument that fires each event.
- **Transitions** — a session MUST change state only along a row of the table of the state the
  session is in. An event that behaves the same in every state needs no row: `human: abandon` is
  one. A state that refuses the event says so below its table. The machine never infers intent: a
  message the machine does not route moves nothing. An interrupt moves nothing either, and the next
  message is a message like any other.
- **Refusals** — a refused event changes nothing, on disk or in the state, and no table lists it.
  Each state lists its refusals below its table, naming the event and the reason.
- **Unmarked statements** — a statement in a state section with no keyword is a `SHOULD` or a
  `SHOULD NOT`.

### S1 ALIGN

#### Context

**Purpose** — Reach a shared understanding of the intent before anything is written, so that no
solution answers a misunderstood problem. The machine starts here, and every iteration and every
quick pass that ends comes back here.

**Owner** — Both. The agent asks and reports; the human moves the machine.

**Entered from** — `S3` through `G4`, `S7` through `G8`, a scope switch, and `human: abandon`.

**Guidelines** — ask, do not guess. Restate the intent and name the assumptions behind the
restatement. Keep asking until the requirement is unambiguous, then say so.

#### Rules

- The agent MAY ask questions, read the repo, propose options, voice uncertainty and report
  status.
- The agent MUST NOT modify any file, including a spec.
- `G1` is the agent's own decision that the requirement is clear. It moves nothing: while the
  requirement is unclear the agent keeps asking.
- Arriving from `S3` by `agent: plan stuck` keeps the iteration: the plan is stuck, so the
  iteration pauses for the human.

| event | gate | effect |
|---|---|---|
| `human: proceed` | `G2` | moves to `S2` |
| `human: quick pass` | `G0` | moves to `S5` |

**Rejection reasons**

- any agent event: the agent has no gate here.

### S2 SPEC

#### Context

**Purpose** — The spec holds the human's expectations and requirements and is the source of truth
for them. The spec is the only part of this prototype that survives the throw-away code. Working
on the spec is working on the problem: an agreed spec change is the signal that the technical
details can be decided.

**Owner** — Agent.

**Entered from** — `G2`, once the human agrees the requirement is clear.

**Guidelines** — write only what was agreed in `S1`; no new scope, no solution design, no hedging.
Ask rather than invent a decision.

#### Rules

- The agent MAY modify any `.md` file directly under the current scope's `specs/`, create one, and
  read anything.
- The agent MUST NOT delete a spec file, or touch a file outside `specs/`.
- The agent complies with every requirement of the spec of specs for every edit.
- The agent answers a message that questions the wording with an edit in place, not with a reply.
- The human MAY edit a spec file by hand: the spec is the only artifact that the human and the
  agent both write. The agent SHOULD check for a hand edit at the start of every turn. A missed edit
  means the agent works from a stale spec.

| event | gate | effect |
|---|---|---|
| `human: proceed` | `G3` | moves to `S3` |

**Rejection reasons**

- `human: quick pass`: there is no quick pass out of a spec review.
- any agent event: the agent has no gate here.

### S3 PLAN

#### Context

**Purpose** — Turn the approved spec into unambiguous technical steps. The plan keeps the agent
focused on the spec changes and on nothing else, at the quality the spec asks for. The archive
keeps it as context for a later iteration, if needed. The human does not read or review the plan.

**Owner** — Agent.

**Entered from** — `G3`, and `G5` when the plan could not be followed. A `G5` edge needs an
iteration of the session's own, so it never happens in a quick pass started at `G0`.

**Guidelines** — plan one iteration only, with steps that are concrete and verifiable. Verify the
plan is unambiguous before leaving `S3`. Do not plan beyond the spec: a plan that needs more than
the spec allows has found a spec gap. Name the shell commands the plan defers to `S4`. Say what
each outcome would implicate.

#### Rules

- The agent MAY modify the current scope's `PLAN.md` only. The file starts from the plan template
  with the heading `# Plan — iteration <id>`, written when the iteration started, above the plan
  body. The agent MAY read anything.
- The agent MUST NOT modify code or the spec.
- The plan SHOULD define the quality gates the change must pass. A gate nothing states is a claim
  nobody checked.
- `G4` is the agent's gate and no one else's. The gate slows the agent down and makes the agent
  think; the gate is not a permission.

| event | gate | effect |
|---|---|---|
| `agent: plan ready` | `G4` | moves to `S4`: the plan is unambiguous |
| `agent: plan stuck` | `G4` | moves to `S1`, handing the human the stuck plan; the plan stays on disk and the iteration stays open, paused and held |

**Rejection reasons**

- `agent: plan wrong` and `agent: work done`: only `S1` and `S4` are exits.
- `human: proceed` and `human: quick pass`: the human has no gate here.

### S4 IMPLEMENT

#### Context

**Purpose** — Do the planned work and prove it passes the agent tests, without expanding scope.

**Owner** — Agent.

**Entered from** — `G4`, once the plan is approved, and `G6` when a quick pass is allowed.

**Guidelines** — follow the plan. When done, report what changed, how it was verified, and what was
not run. Run the tests before leaving `S4`.

#### Rules

- The agent MAY edit any file under the current scope's root, run shell commands and run tests.
- The agent SHOULD NOT change the spec, or add or clean up what the plan does not contain. 
  **Why:** the plan exists to prevent scope creep in the first place.
- The agent SHOULD pass every quality gate the plan names before moving to `S6`. A gate left
  unrun is work reported as done.
- The agent SHOULD move to `S3` when the plan cannot be followed or a new finding invalidates the
  plan.
  The plan is what needs fixing then.

| event | gate | effect |
|---|---|---|
| `agent: work done` | `G5` | moves to `S6` |
| `agent: plan wrong` | `G5` | moves to `S3` in the same turn on the same iteration; the plan is revised rather than abandoned |

**Rejection reasons**

- `agent: plan wrong`: the session holds no iteration, so there is no plan to revise and no approved
  spec.
- `agent: plan ready` and `agent: plan stuck`: only `S3` and `S6` are exits.
- `human: proceed` and `human: quick pass`: the human has no gate here.

### S5 QUICK

#### Context

**Purpose** — A quick pass for small fixes that do not change the spec: no ceremony for a typo
or a cosmetic bug. The human still decides what is small.

**Owner** — Both; only the human decides that a quick pass is allowed.

**Entered from** — `S1` through `G0`, before a plan exists, or `S6` through `G7`, after a bug or a
cosmetic issue.

**Guidelines** — keep it a conversation. Confirm the change is small and agreed before
implementation starts. If the change needs a spec or plan change, say so and hand the decision back
to the human.

#### Rules

- The agent MAY chat and read the repo. A quick pass blocks nobody and is blocked by nobody.
- The agent MUST NOT modify any file. A quick pass produces no artifact: no spec, no plan.

| event | gate | effect |
|---|---|---|
| `human: proceed` | `G6` | moves to `S4`, with the agreed change standing in for the plan, and nothing written on the way |

**Rejection reasons**

- `human: quick pass`: the session is already in a quick pass.
- any agent event: a quick pass has no plan to work through.

### S6 TEST

#### Context

**Purpose** — Make the human look at the result instead of trusting the agent's tests. This catches
the case where everything passes and the behaviour is still wrong. Chat stays available, so the human can ask how to test what was built.

**Owner** — Human.

**Entered from** — `G5`, once the implementation is complete.

**Guidelines** — wait. Be reachable and precise when asked, and do nothing until the human decides.

#### Rules

- The agent MAY answer questions, explain the change, point at where to look, and read code if
  asked.
- The agent MUST NOT modify files, fix things proactively, or start new work.
- The agent MAY advise how to scope the next iteration.

| event | gate | effect |
|---|---|---|
| `human: proceed` | `G7` | moves to `S7` |
| `human: quick pass` | `G7` | moves to `S5` |

**Rejection reasons**

- any agent event: no agent edge leaves `S6`.

### S7 NOTES

#### Context

**Purpose** — Have the human reflect on the iteration — on what was built and on how the workflow
felt — before moving on. The notes are the human's own; nothing reads the notes.

**Owner** — Human. No chat: the state takes a decision, not a message.

**Entered from** — `G7`, once the work works or a bigger change is wanted. An iteration that wrote a
plan gets `> completed <date>` under its heading.

**Guidelines** — stay out of the way; this is a reminder to the human, not a task for the agent.

#### Rules

- The agent MUST NOT act here and modifies no file. `S7` asks the agent nothing.
- `S7` takes no message: the two `G8` events are the whole input.

| event | gate | effect |
|---|---|---|
| `human: work on the workflow` | `G8` | switches to the workflow scope |
| `human: back to aligning` | `G8` | moves to this scope's `S1` |

**Rejection reasons**

- a dismissal: nothing is chosen, and the session stays in `S7`.
- `human: proceed`: it moves nothing, and `S7` offers the decision again.
- `human: abandon`: nothing is open on entering `S7`, so there is nothing left to abandon.
- `human: quick pass` and any agent event: there is no free-text way out.

### S8 REPAIR

#### Context

**Purpose** — Fix the implementation when the implementation cannot explain what it sees. Not a place
to work: the failsafe.

**Owner** — Both. A free session: chat and edits alternate freely.

**Entered from** — repair mode only. A session that resumes with `S8` recorded returns to repair
mode.

**Iteration record** — none: repair mode writes no record and changes no scope's.

**Guidelines** — find the bug, fix the bug, and say what the agent changed. The fix takes effect at
the next restart.

#### Rules

- The agent MAY modify anything inside `workflow/`, and run any shell command or use any tool the
  session has.
- The agent SHOULD NOT leave a tool behind: the agent removes a tool that the agent added in `S8`
  again when the session leaves.
  *Why:* a tool left behind changes what the next session can do.
- The agent SHOULD NOT touch the project outside `workflow/`: `S8` fixes the implementation, not the
  project.
- No event moves the session out of `S8`: the state has no exit, so it has no transition table. A
  restart clears repair mode, which is the only other way out.

**Rejection reasons**

- every event, `human: abandon` included: refused.

## Iterations

### Context

Every session in the project shares one workflow, made of two scopes. **Assumption:** every session
is started in the project folder; a session started elsewhere is out of scope of this spec.

There is no heartbeat and no unlock event: the scope's record is the only state. **Assumption:** a
second session on the same folder shares the files and needs no further protocol.

Nothing protects two sessions from editing the same file, in one scope or across the boundary. The
open iteration protects its artifacts, not the working tree: the spec in flight, `PLAN.md`, the
archive and the human's hand-test of a planned change.

An iteration is what keeps two sessions out of each other's way.

### Rules

- An iteration starts when a session enters `S2` in a scope that holds no open iteration.
- An iteration ends on entering `S7` or on `human: abandon`.
- A scope switch pauses an open iteration: the iteration stays open.
- Ending an iteration archives the plan of the iteration and allocates the next id of the
  scope.
- `human: abandon` marks the plan `> abandoned <date>` before the session moves to `S1`.
- An iteration holds one id and belongs to one session: the session that started the iteration owns
  it.
- An iteration holds at most one plan.
- A quick pass is no iteration: it has no id and no plan.
- A quick pass that starts inside an open iteration keeps that iteration's id and plan.
- A session is always in exactly one state.
- A session MAY work on one iteration after the other.
- Sessions in some states own no iteration.

## Scopes

### Context

A project is maintained in two tracks: the project itself, and the workflow that governs it. A
single command switches the session between the two, so the workflow is maintained in the same
session as the project. Each track is a **scope**: the project scope and the workflow scope.

### The two scopes

| scope | root |
|---|---|
| `project` | `.` |
| `workflow` | `workflow/` |

- Every artifact path of a state is relative to the current scope's root. This is the only thing a
  scope changes about the state machine.
- The workflow scope acts as a virtual root inside the project root.
- Nothing is shared between the two scopes except the harness and the session.

### What a scope owns

- **One iteration at a time** per scope. A session MAY hold an open iteration in each scope at the
  same time. `S4` in the project scope beside `S3` in the workflow scope is a legal pair.
- An iteration id never repeats inside the scope.

### A blocked session

- A session that starts an iteration while the scope holds another session's open iteration is
  blocked.
- The workflow refuses `human: proceed` for a blocked session.
- **Blocking** happens in one scope only: the other scope stays free.

### Switching

Only one scope is ever active per session. The inactive scope remains as it stands in the
background. A switch makes the current scope inactive and the other scope current.

- `human: work on the workflow` switches to the workflow scope and resumes the scope exactly where
  the scope stopped.
- `human: work on the project` switches back and resumes the project scope as the scope stands.

### The scope boundary

- `workflow/` belongs to the workflow scope. The project scope SHOULD NOT edit it, `S4` included:
  the boundary between the two tracks is what the second scope is for.
  *Why:* nothing enforces the boundary. `S4` and `S8` have free shell access, so the boundary is a
  rule, not a sandbox.

## The rest of the spec

*See also:* [Pi plugin](./pi-plugin.md)
