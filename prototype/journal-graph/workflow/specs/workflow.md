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
   phase, and write tools are disabled in brainstorming and specification phases.

The machine runs in one of two scopes, `project` or `workflow`. This file states the machine and the
two scopes it runs in.

*See also:* [Glossary](./glossary.md)

*See also:* [Spec of specs](./spec.md)

## States

### About

A state section uses the following notation.

- **Owner** — *Human*: the agent waits and only answers when asked. *Agent*: the agent acts and
  moves the machine itself. *Both*: free conversation, the human moves the machine.
- **Gates** (`G1`–`G8`) — each gate names the edges it guards; one gate may guard several rows, and
  each row names one gate.
- **Events** — a row's event is written `<actor>: <name>`, with the actor `human` or `agent`. An
  event names a decision rather than a destination, so two rows may carry the same event.
  `pi-plugin.md` states the instrument that fires each event.

### Rules

- **Transitions** — a session MUST change state only along a row of the table of the state the
  session is in. An event that behaves the same in every state needs no row. `human: abandon` and
  both scope switches are machine-wide: they take no row, and no state refuses them but `S8`. A
  state that refuses the event says so below its table. The machine never infers intent: a message
  the machine does not route moves nothing. An interrupt moves nothing either, and the next message
  is a message like any other.
- **Refusals** — a refused event MUST change nothing, on disk or in the state. Each state lists its
  refusals below its table, naming the event and the reason.
- **Unmarked statements** — the agent MUST read a statement in this file's per-state `Rules` section
  with no keyword as a `SHOULD` or a `SHOULD NOT`.

### S1 ALIGN

#### Context

**Purpose** — Reach a shared understanding of the intent before anything is written, so that no
solution answers a misunderstood problem. The machine starts here, and every iteration and every
quick pass that ends comes back here.

**Owner** — Both. The agent asks and reports; the human moves the machine.

#### Rules

- The agent MAY ask questions, read the repo, propose options, voice uncertainty and report
  status.
- The agent MUST NOT modify any file, including a spec.
- The agent SHOULD restate the intent and name the assumptions behind the restatement.
  *Why:* an agreed restatement is the only evidence that the problem is understood.
- The agent SHOULD keep asking until the intent admits only one reading.
  *Why:* a guessed reading becomes a requirement nobody agreed.
- The agent SHOULD announce that the requirement is unambiguous.
  *Why:* the human moves the machine on the agent's word, and a silent agent leaves them guessing.
- Arriving from `S3` by `agent: plan stuck` keeps the iteration: the plan is stuck, so the
  iteration pauses for the human.

| event | gate | effect |
|---|---|---|
| `human: proceed` | `G1` | moves to `S2` |
| `human: quick pass` | `G2` | moves to `S5` |

**Rejection reasons**

- any agent event: the agent has no gate here.

### S2 SPEC

#### Context

**Purpose** — The spec holds the human's expectations and requirements and is the source of truth
for them. The spec is the only part of this prototype that survives the throw-away code. Working
on the spec is working on the problem: an agreed spec change is the signal that the technical
details can be decided.

**Owner** — Agent.

#### Rules

- The agent MAY modify any `.md` file directly under the current scope's `specs/`, create one, and
  read anything.
- The agent MUST NOT delete a spec file, or touch a file outside `specs/`.
- The agent complies with every requirement of the spec of specs for every edit.
- The agent SHOULD write only what the human agreed in `S1`.
  *Why:* the spec records the human's decisions, not the agent's.
- The agent SHOULD ask instead of deciding a detail on the human's behalf.
  *Why:* a decision the agent takes alone enters the spec as a requirement nobody agreed.
- The agent SHOULD NOT state how the code does it.
  *Why:* how the code works is the plan's to decide, and the spec outlives the code.
- The human MAY edit a spec file by hand: the spec is the only artifact that the human and the
  agent both write.
- The agent SHOULD check for a hand edit at the start of every turn.
  *Why:* a missed edit means the agent works from a stale spec.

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

#### Rules

- The agent MAY modify the current scope's `PLAN.md` and read anything.
- The agent MUST NOT modify any other file.
- The agent SHOULD plan the current iteration only.
  *Why:* the main purpose of the plan is to help the agent focus on the current iteration alone.
- The plan SHOULD state steps that are concrete and verifiable.
  *Why:* this is so the agent can verify if they are keeping to the plan as intended and change course in time if needed.
- The agent SHOULD NOT plan beyond the spec.
  *Why:* a plan that needs more than the spec allows has found a spec gap.
- For steps that later decisions depend on, the plan SHOULD say what each outcome would implicate.
  *Why:* an outcome nobody can read changes no decision.
- The plan SHOULD define the quality gates the change must pass. A gate nothing states is a claim
  nobody checked.
- `G4` is the agent's gate and no one else's. The gate slows the agent down and makes the agent
  think.

| event | gate | effect |
|---|---|---|
| `agent: plan ready` | `G4` | moves to `S4`: the plan is unambiguous |
| `agent: plan stuck` | `G4` | moves to `S1`, handing the human the stuck plan; the plan stays on disk and the iteration stays open and paused |

**Rejection reasons**

- `agent: plan wrong` and `agent: work done`: only `S1` and `S4` are exits.
- `human: proceed` and `human: quick pass`: the human has no gate here.

### S4 IMPLEMENT

#### Context

**Purpose** — Do the planned work and prove it passes the agent tests, without expanding scope.

**Owner** — Agent.

#### Rules

- The agent MAY edit any file under the current scope's root, run shell commands and run tests.
- The agent SHOULD NOT modify the other scope's root.
  *Why:* the two scopes are separate tracks, and an edit across the boundary changes a scope whose
  state the session does not hold.
- The agent SHOULD follow the plan.
  *Why:* otherwise the work from `S3` would have been meaningless.
- The agent SHOULD NOT change the spec, or add or clean up what the plan does not contain.
  **Why:** the plan exists to prevent scope creep in the first place.
- The agent SHOULD run the tests and pass every quality gate the plan names before moving to `S6`.
  A gate left unrun is work reported as done.
- The agent SHOULD report what changed, how it was verified and what was not run.
  *Why:* the human tests what the agent reports, so an unreported gap is untested work.
- When the plan cannot be followed or a new finding invalidates the plan, the agent SHOULD move to
  `S3`.
  The plan is what needs fixing then.

| event | gate | effect |
|---|---|---|
| `agent: work done` | `G5` | moves to `S6` |
| `agent: plan wrong` | `G5` | moves to `S3` in the same turn on the same iteration; the plan is revised rather than abandoned |

**Rejection reasons**

- `agent: plan wrong` without an open iteration: there is no plan to revise and no approved spec.
- `agent: plan ready` and `agent: plan stuck`: only `S3` and `S6` are exits.
- `human: proceed` and `human: quick pass`: the human has no gate here.

### S5 QUICK

#### Context

**Purpose** — A quick pass for small fixes that do not change the spec: no ceremony for a typo
or a cosmetic bug.

**Owner** — Both; only the human starts a quick pass.

#### Rules

- The agent MAY chat and read the repo. A quick pass owns no iteration: it blocks no session and it
  is never a blocked session.
- The agent MUST NOT modify any file: a quick pass produces no artifact.
- The agent SHOULD confirm that the change is small and agreed before implementation starts.
  *Why:* a quick pass that grows is a feature nobody planned.
- When the change needs a spec or plan change, the agent SHOULD hand the decision back to the
  human.
  *Why:* a quick pass that changes the spec has already left the quick pass.

| event | gate | effect |
|---|---|---|
| `human: proceed` | `G6` | moves to `S4`, with the agreed change standing in for the plan, and nothing written on the way |

**Rejection reasons**

- `human: quick pass`: the session is already in a quick pass.
- any agent event: only the human moves a quick pass.

### S6 TEST

#### Context

**Purpose** — Make the human look at the result instead of trusting the agent's tests. This catches
the case where everything passes and the behaviour is still wrong. Chat stays available, so the
human can ask how to test what was built.

**Owner** — Human.

#### Rules

- The agent MAY answer questions, explain the change, point at where to look, and read code if
  asked.
- The agent MUST NOT modify files, fix things proactively, or start new work.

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

#### Rules

- The agent MUST NOT act in `S7`: the state asks the agent nothing.
- `S7` routes no chat: the `G8` event is its only transition.

| event | gate | effect |
|---|---|---|
| `human: back to aligning` | `G8` | moves to this scope's `S1` |

**Rejection reasons**

- dismissing the selector: nothing is chosen, and the session stays in `S7`.
- `human: proceed`: it moves nothing, and `S7` offers the decision again.
- `human: quick pass` and any agent event: neither is an edge out of `S7`.

### S8 REPAIR

#### Context

**Purpose** — Fix the implementation when the implementation cannot explain what it sees. Not a place
to work: the failsafe.

**Owner** — Both. A free session: chat and edits alternate freely.

**Open iteration** — none: repair mode starts none and ends none.

#### Rules

- The harness enters `S8` through repair mode only.
- The agent MAY modify anything inside `workflow/`, and run any shell command or use any tool the
  session has.
- The agent SHOULD NOT leave a tool behind: the agent removes a tool that it added once the session
  leaves `S8`.
  *Why:* a tool left behind changes what the next session can do.
- The agent SHOULD NOT touch the project outside `workflow/`: `S8` fixes the implementation, not the
  project.
- The agent SHOULD report what it changed in `S8`.
  *Why:* the fix takes effect at the next restart, so an unreported change reaches the human as a
  surprise.
- No event moves the session out of `S8`: the state has no exit, so it has no transition table. A
  restart clears repair mode, which is the only other way out.

**Rejection reasons**

- every event, `human: abandon` included: refused.

## Iterations

### Context

Every session in the project shares one workflow, made of two scopes. **Assumption:** every session
is started in the project folder; a session started elsewhere is out of scope of this spec.

There is no heartbeat and no unlock event: a scope's open iteration is the only shared state.
**Assumption:** a second session on the same folder shares the files and needs no further protocol.

Nothing protects two sessions from editing the same file, in one scope or across the boundary. The
open iteration protects its artifacts, not the working tree: the spec in flight, `PLAN.md`, the
archive and the human's hand-test of a planned change.

An iteration is what keeps two sessions out of each other's way.

### About

Two verbs carry the relations in this file. **Own** — whose it is, or who is answerable for it. A
session owns the open iteration, and a state's owner is the human or the agent. **Hold** — where it
is and how many: a scope holds iterations, and an iteration holds a plan and an id.

A scope holds its iterations; the open one is owned by one session.

### Rules

- An iteration starts when a session enters `S2` in a scope that holds no open iteration.
- An iteration ends on entering `S7` or on `human: abandon`.
- A scope switch pauses an open iteration: the iteration stays open.
- Ending an iteration archives the plan of the iteration.
- `human: abandon` moves the session to this scope's `S1`.
- `human: abandon` marks the plan of the open iteration `> abandoned <date>`.
- Entering `S7` marks the plan of the iteration `> completed <date>`.
- An iteration holds one id. The session that started the iteration owns it.
- A scope allocates the iteration's id when the iteration starts.
- An iteration holds at most one plan.
- The harness MUST write `PLAN.md` from the template when the iteration starts, with the heading
  `# Plan — iteration <id>`.
- A quick pass is no iteration: it has no id and no plan.
- A quick pass that starts inside an open iteration keeps that iteration's id and plan.
- A quick pass holds no plan, so entering `S7` or `human: abandon` marks nothing.
- A session is always in exactly one state.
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

- Every artifact path of a state is relative to the current scope's root. This is the only thing a
  scope changes about the state machine.
- The workflow scope's root is a folder inside the project root. Nothing else is shared between the
  two scopes except the harness and the session.

### What a scope holds

- **One iteration at a time** per scope. A session MAY own an open iteration in each scope at the
  same time. `S4` in the project scope beside `S3` in the workflow scope is a legal pair.
- An iteration id never repeats inside the scope.

### A blocked session

- A session that starts an iteration while the scope holds another session's open iteration is a
  blocked session.
- The workflow refuses `human: proceed` for a blocked session.
- A blocked session blocks one scope only: the other scope stays free.

### Switching

Only one scope is current per session. The other scope remains as it stands in the background. A
switch makes the other scope current.

- A switch is available in every state and moves no state.
- `human: work on the workflow` switches to the workflow scope and resumes the scope exactly where
  the scope stopped.
- `human: work on the project` switches back and resumes the project scope as the scope stands.

## The rest of the spec

*See also:* [Pi plugin](./pi-plugin.md)
