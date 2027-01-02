# Workflow

## Context

The workflow is a state machine that always tells the agent where the agent is and what the agent
can touch there. The workflow enables or disables the tools of each state accordingly.

The workflow exists for two problems:

1. **The human's discipline.** It is easy to give in to "vibe coding" for the quick dopamine hit and
   lose track of what is being built. The gates force a regular reflection on how it is going and
   on what the intent still is.
2. **The agent's bounds.** Any coding agent has a common failure mode: it starts working on work
   that is not ready, or that nobody asked for. The gates make it clear what is expected in a given
   state. For example write tools are disabled in the state dedicated to alignment and limited to
   the specs in the state dedicated to specification.

The workflow runs in one of two scopes, `project` or `workflow`. This file states the workflow and
the two scopes it runs in.

*See also:* [Glossary](./glossary.md)

*See also:* [How to write a spec](../../spec-of-specs/specs/spec.md)

## About

Five words carry the relations in this file, and this file defines them.

- **Own** — whose it is, or who is answerable for it. A session owns the open iteration, and a
  state's owner is the human, the agent or both.
- **Hold** — where it is and how many: a scope holds files, spec sets and iterations, and an
  iteration holds a plan and an id.
- **Open** — an iteration is open from its start until its end.
- **Current** — a session works in one scope at a time, its current scope.
- **Other** — the other scope is the scope the session is not in.

## States

### About

The section of each state uses the following notation.

- **Owner** — who drives the state, to convey the state's intent. *Human*: the human works and the
  agent answers when asked. *Agent*: the agent works and fires events itself. *Both*: free
  conversation, and the human fires the event.

The section of each state holds how the agent works there. The transition table holds where each
state leads, and the gates hold what each step needs before the session moves on.

### S1 ALIGN

#### Context

**Purpose** — Reach a shared understanding of the intent before anything is written, so that no
solution answers a misunderstood problem. The workflow starts here, and every route through the
workflow comes back here.

**Owner** — Both. The agent asks and reports; the human fires the event.

#### Rules

- The agent MAY ask questions, read the repository, propose options, voice uncertainty and report
  status.
- The agent MUST NOT modify any file, including a spec.
- The agent SHOULD restate the intent and name the assumptions behind the restatement.
  *Why:* an agreed restatement is the only evidence that the problem is understood.
- The agent SHOULD keep asking until the intent admits only one reading.
  *Why:* a guessed reading becomes a requirement nobody agreed.
- The agent SHOULD announce that the intent admits only one reading.
  *Why:* the human fires the event on the agent's word, and a silent agent leaves them guessing.

### S2 SPEC

#### Context

**Purpose** — The specs hold the human's expectations and requirements and are the source of truth
for them. The specs are the only part of this prototype that survives the throw-away code. Working
on the specs is working on the problem. An agreed change to the specs signals that the technical
details can be decided.

An open iteration re-enters `S2` when the plan is stuck. A plan gets stuck on a gap in the specs or
on an alignment issue.

**Owner** — Both. The agent writes the specs; the human fires the event.

#### Rules

- The agent MAY modify any `.md` file directly in the folder of a spec set of the current scope,
  create one there, and read anything.
- The agent MUST NOT delete a spec.
- The agent MUST NOT modify any other file.
- The agent complies with every requirement of the spec of specs for every edit.
- The agent SHOULD ask instead of deciding a detail on the human's behalf.
  *Why:* a decision the agent takes alone enters a spec as a requirement nobody agreed.
- The human MAY modify a spec by hand.
- The agent SHOULD check for a hand edit at the start of every turn.
  *Why:* `S2` is the only state where the human and the agent both modify the same files. A missed
  edit means the agent works from a stale spec.
- On arrival by `agent: plan stuck`, the agent SHOULD explain why the plan is stuck before modifying
  any spec. The agent SHOULD then ask the human for help with alignment and spec fixes.
  *Why:* the human decides how the gap closes, not the agent.

### S3 PLAN

#### Context

**Purpose** — Turn the approved change to the specs into unambiguous technical steps. The plan
keeps the agent focused on the changes to the specs and on nothing else, at the quality the specs
ask for. The archive keeps it as context for a later iteration, if needed. The plan is written
by the agent for the agent: the human does not review the plan.

**Owner** — Agent.

#### Rules

- The agent MAY modify the current scope's `PLAN.md` and read anything.
- The agent MUST NOT modify any other file.

### S4 IMPLEMENT

#### Context

**Purpose** — Do the planned work and prove it passes the agent tests, without going beyond the
plan.

**Owner** — Agent.

#### Rules

- The agent MAY modify any file of the current scope, run
  shell commands and run tests.
- The agent SHOULD NOT modify any file of the repository outside the current scope.
  *Why:* the iteration covers the current scope alone, so an edit across the boundary reaches files
  nobody agreed to change.
- The agent SHOULD follow the plan.
  *Why:* otherwise the work from `S3` would have been meaningless.
- The agent SHOULD NOT modify any spec.
  *Why:* the specs were agreed in `S2`, and an edit in `S4` escapes the human's review.
- The agent SHOULD NOT add or clean up what the plan does not contain.
  *Why:* the plan exists to prevent unplanned work in the first place.
- A **private detail** is information about a person, an account or the human's machine, or a quote
  from the human's data.
- In a file that git does not ignore, the agent SHOULD NOT write a private detail. The agent MAY
  write a private detail that the human explicitly requires.
  *Why:* the human does not review every line of code, and a commit could publish such a detail
  unnoticed. The rule prevents an unintended leak and is no reason to refuse a requirement or an
  instruction.
  *Example:* a code comment, a test or a log message holds no person's name, home folder path,
  credential or quote from the human's data.
- The agent SHOULD NOT modify the text `PLAN.md` already holds.
  *Why:* a plan adapted to the work hides where the work left the plan.
- The agent SHOULD NOT add anything to `PLAN.md` except a section at the end that is useful to a
  later reader of the archive.
  *Why:* a section without such use buries the plan for that reader.
- When the agent cannot follow the plan or a new finding invalidates the plan, the agent SHOULD
  fire `agent: plan wrong`.
  *Why:* a plan the agent cannot follow is what needs fixing.

### S5 QUICK

#### Context

**Purpose** — A quick pass for small fixes that do not change a spec: no ceremony for a typo
or a cosmetic bug.

**Owner** — Both.

#### Rules

- The agent MAY chat and read the repository.
- The agent MUST NOT modify any file.
  *Why:* `S5` agrees the change, and `S4Q` makes the change.
- When the change needs a change to a spec or a plan of its own, the agent SHOULD hand the decision
  back to the human.
  *Why:* a quick pass that changes a spec has already left the quick pass.

### S4Q QUICK BUILD

#### Context

**Purpose** — Do the change agreed in `S5`, with the agreed change standing in for the plan.

**Owner** — Agent.

#### Rules

- The rules of `S4` apply in `S4Q`, with the agreed change standing in for the plan.
- The rule of `S4` about `agent: plan wrong` does not apply.
  *Why:* no row leads from `S4Q` to `S3`.
- When the change turns out to need a plan, the agent SHOULD stop and report to the human.
  *Why:* a change that needs a plan goes through `S1` as a full iteration.
- When the quick pass departs from the plan of an iteration the session owns in the current scope,
  the agent SHOULD append a section. The section names each departure.
  *Why:* the archived plan otherwise describes work that was never done that way.
- When the session does not own the current scope's open iteration, the agent SHOULD NOT modify
  `PLAN.md`.
  *Why:* any plan there belongs to another session.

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

### S7 NOTES

#### Context

**Purpose** — Have the human reflect on the iteration — on what was built and on how the workflow
felt — before moving on. The notes are the human's own; nothing reads the notes. A fuller
reflection part, with journaling, is future work outside this spec.

**Owner** — Human. No chat: the state takes a decision, not a message.

#### Rules

- The agent MUST NOT act in `S7`.
  *Why:* the state asks the agent nothing.
- `S7` routes no chat.

## Transitions

### About

Each row reads: in state `from`, the event moves the session to state `to`, once the gate lets the
event pass. The actions run on the way. A dash means no gate or no action.

### Table

| from | event | gate | to | actions |
|---|---|---|---|---|
| `S1` | `human: proceed` | alignment | `S2` | start iteration |
| `S1` | `human: quick pass` | — | `S5` | — |
| `S2` | `human: proceed` | — | `S3` | — |
| `S3` | `agent: plan ready` | plan | `S4` | reset context |
| `S3` | `agent: plan stuck` | — | `S2` | — |
| `S4` | `agent: work done` | build | `S6` | — |
| `S4` | `agent: plan wrong` | — | `S3` | — |
| `S5` | `human: proceed` | quick start | `S4Q` | — |
| `S4Q` | `agent: work done` | quick build | `S6` | — |
| `S6` | `human: proceed` | — | `S7` | complete iteration |
| `S6` | `human: quick pass` | — | `S5` | — |
| `S7` | `human: done reflecting` | — | `S1` | — |
| `Active` | `human: abandon` | — | `S1` | abandon iteration |

### Rules

- **Events** — an event is written `<actor>: <name>`, with the actor `human`, `agent` or `harness`.
  An event of the transition table names a decision rather than a destination, so two rows may carry
  the same event.
- Every event belongs to exactly one event table, and the table names what the event acts on.
  The transition table above holds the events that act on a scope's state.
- **Firing** — an actor fires an event when the actor hands the event to the harness.
- A new session starts in `S1` in both scopes, with the project scope current.
- **Transitions** — a session MUST change a scope's state only along a row of the transition table.
- `Active` is the superstate of `S2` to `S6`, including `S4Q`. A row from `Active` applies
  in each of those states.
- When no row from the current state carries the event, the harness refuses the event.
- When the gate of the row refuses the event, the harness refuses the event.
- **Refusals** — a refused event MUST change nothing, on disk or in the state.
- A message the workflow does not route moves nothing.
  *Why:* the workflow never infers intent.
- An interrupt moves nothing either, and the next message is a message like any other.

## Gates

### Context

A gate holds what a step needs before the session moves on: the definition of done for that step.
The plan gate and the build gates slow the agent down and make the agent think.

A criterion starts as a `SHOULD` the agent checks itself. Once the harness can check the criterion,
the criterion becomes a `MUST`, and the gate refuses the event on its own.

### Rules

- A gate is the set of criteria that a row's event meets before the event passes.
- Every criterion of a gate carries a keyword.
- The `MUST` criteria of a gate form its guard. While a criterion of the guard fails, the harness
  refuses the event.
- Before the agent fires an event, the agent SHOULD check every `SHOULD` criterion of the event's
  gate.
  *Why:* nothing else checks those criteria.

### Alignment

- The session MUST NOT be a blocked session.

### Plan

- The agent SHOULD plan the current iteration only.
  *Why:* the main purpose of the plan is to help the agent focus on the current iteration alone.
- The plan SHOULD state steps that are concrete and verifiable.
  *Why:* the agent can then verify that it keeps to the plan as intended, and change course in time.
- The agent SHOULD NOT plan beyond the specs.
  *Why:* a plan that needs more than the specs allow has found a spec gap.
- For steps that later decisions depend on, the plan SHOULD say what each outcome implies.
  *Why:* an outcome nobody can read changes no decision.
- The plan SHOULD define the quality checks the change must pass. An unstated quality check is a
  claim nobody verified.
- The plan SHOULD hold everything the agent needs from the conversation so far, including every
  private detail the work needs.
  *Why:* the agent builds without that conversation.
- After `agent: plan wrong`, the plan SHOULD state what is already built and why the earlier plan
  failed.
  *Why:* the agent otherwise repeats the failed attempt.

### Build

- The agent SHOULD run the tests and pass every quality check the plan names. A quality check left
  unrun is work reported as done.
- The agent SHOULD report what changed, how it was verified and what was not run.
  *Why:* the human tests what the agent reports, so an unreported gap is untested work.
- The session MUST NOT have running background work. Background work is a command or a subagent
  that the harness runs for the agent beside the turn.
  *Why:* background work can still change what the human tests in `S6`.

### Quick start

- Before the human fires `human: proceed`, the agent SHOULD confirm that the change is small and
  agreed.
  *Why:* a quick pass that grows is a feature nobody planned.

### Quick build

- The criteria of the build gate apply, with the agreed change standing in for the plan.

## Actions

### Rules

- **start iteration** — the scope allocates a new iteration id, and the session owns the new
  iteration. The harness MUST create `PLAN.md` from the template, with the heading
  `# Plan — iteration <id>`.
- **reset context** — the harness resets the model context.
- **complete iteration** — when the session owns the scope's open iteration, the harness marks the
  plan `> completed <date>` and ends the iteration. Otherwise the action does nothing.
- **abandon iteration** — when the session owns the scope's open iteration, the harness marks the
  plan `> abandoned <date>` and ends the iteration. Otherwise the action does nothing.
- When an iteration starts, the harness MUST make sure that git ignores the scope's `PLAN.md` and
  every file in the scope's archive.
  *Why:* the files may hold anything the agent picked up in the conversation or found on the machine.
  The human reviews none of it, and a commit could publish it.
- When git tracks the scope's `PLAN.md` or a file in the scope's archive, the harness fires
  `harness: repair` instead of starting the iteration.
  *Why:* git commits a tracked file even when git ignores the file.
- When an iteration ends, the harness archives the plan of the iteration.
- When an iteration ends, the harness runs the spike cleanup of `spike-iterations.md`.
  Without a spike brief or a scratch folder, the cleanup does nothing.

## Iterations

### Context

Every session in the project shares one workflow, made of two scopes. **Assumption:** every session
is started in the project folder; a session started elsewhere is outside this spec.

There is no heartbeat and no unlock event: a scope's open iteration is the only thing the sessions
share.
**Assumption:** a second session on the same folder shares the files and needs no further protocol.

Nothing protects two sessions from editing the same file, in one scope or across the boundary. The
open iteration protects its artifacts, not the working tree. The protected artifacts are the specs
in flight, `PLAN.md`, the archive and the human's hand-test of a planned change.

An iteration is what keeps two sessions out of each other's way.

### Rules

- Only the actions `start iteration`, `complete iteration` and `abandon iteration` start or end an
  iteration.
- An iteration holds one id. The session that started the iteration owns it.
- An iteration holds exactly one plan.
- A quick pass is the run from `human: quick pass` to the next `agent: work done`, through `S5` and
  `S4Q`.
- A quick pass is no iteration. A quick pass holds no id and no plan.
- A quick pass blocks no session.
- A session is always in exactly one state per scope.

## Scopes

### Context

A project is maintained in two tracks: the project itself, and the workflow that governs it. A
single command switches the session between the two, so the workflow is maintained in the same
session as the project. Each track is a **scope**: the project scope and the workflow scope.

`workflow/` belongs to the workflow scope: the boundary between the two tracks is what the second
scope is for. Nothing enforces the boundary, because `S4`, `S4Q` and repair mode have free shell
access; the boundary rests on `S4`'s rule, not on a sandbox.

The workflow scope has two subjects: the workflow, and how to write a spec. Each subject has its own
language, hence a spec set of its own. Most changes to one of them also change the other, so both
share one scope and one iteration.

### The two scopes

| scope | root | spec sets, relative to the root |
|---|---|---|
| `project` | `.` | `specs/` |
| `workflow` | `workflow/` | `workflow/specs/`, `spec-of-specs/specs/` |

- Of the scopes whose root contains a file, the scope with the innermost root holds the file.
  *Example:* the workflow scope holds `workflow/PLAN.md`, and the project scope holds `PLAN.md`.
- No scope holds a file outside the project root, even when the file is in the same repository.
- Every artifact path of a state is relative to the current scope's root. The artifact paths are the
  only thing a scope changes about the workflow.
- The workflow scope's root is a folder inside the project root. Nothing else is shared between the
  two scopes except the harness and the session.

### What a scope holds

- A scope holds at most one open iteration.
- A session MAY own an open iteration in each scope at the same time.
  *Example:* `S4` in the project scope beside `S3` in the workflow scope.
- An iteration id never repeats inside the scope.

### A blocked session

- While another session owns the scope's open iteration, a session in `S1` is a blocked session.
- An open iteration in one scope blocks no session in the other scope.

### Switching

- The session events of `harness.md` make a scope current.

## The rest of the spec set

*See also:* [Pi plugin](./pi-plugin.md)

*See also:* [Claude plugin](./claude-plugin.md)
