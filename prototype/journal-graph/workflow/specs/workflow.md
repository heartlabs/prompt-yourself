# Workflow

## Context

The pi plugin in this folder implements the workflow an agent follows while working in this
repository. The workflow is a state machine that always tells the agent where the agent is and
what the agent can touch there. The machine enables or disables the tools of each state
accordingly.

The workflow exists for two problems:

1. **The human's discipline.** It is easy to give in to "vibe coding" for the quick dopamine hit and
   lose track of what is being built. The gates force a regular reflection on how it is going and
   on what the intent still is.
2. **The agent's bounds.** It is a common failure mode for any coding agent that they overeagerly start working on things that are not ready yet or what was not even asked. The gates make it clear what is expected in a given phase and write tools are disabled in brainstorming or specification phases.

The machine runs in one of two scopes, `project` or `workflow`. This file is the machine that runs
in either scope.

*See also:* [Scopes](./workflow-scopes.md), [Glossary](./glossary.md), [Spec rules](./spec.md).

## States

Every load-bearing word is defined in [`glossary.md`](./glossary.md). Conventions used below:

- **Owner** — *Human*: the agent waits and only answers when asked. *Agent*: the agent acts and
  moves the machine itself. *Both*: free conversation, the human moves the machine.
- **Gates** (`G0`–`G8`) are decision points, not states. A gate is a row of the transition table of
  the state before it, and the row says who MAY pass it.
- **Transitions** are a table, one per state, listing only the inputs that are accepted and what
  each one does. A session MUST change state only along a row of the table of the state it is in.
- **Refusals** have no effect: the state stays and nothing on disk changes. A refused input
  therefore never appears in a transition table. An input that no table lists is not an input for
  that state: it changes nothing, and no state is inferred from it. Each state lists its refusals
  below its table, each one naming the input and the reason, and those reasons are where its gates
  will come from.
- **Permissions** are principles, not a tool list: they state what MAY change on disk. The mapping
  to enabled and disabled tools is a plugin detail.
- **Read-only discovery** — pi's read-only tools `grep`, `find` and `ls` are active exactly where
  the shell is gated. The read-only tools cannot write, so the read-only tools grant nothing that
  `read` does not already allow. Where the shell is free, the shell covers the same ground, so the
  plugin does not add the read-only tools.
- **Enforcement** — disk permissions are hard: the plugin removes the tool, and the `tool_call`
  guard refuses it anyway. That is what `MUST` and `MUST NOT` mean here. Everything else in a state
  section is `SHOULD` or `SHOULD NOT` ([`spec.md`](./spec.md)).
- **No inferred intent** — the machine never judges what a message *means*, only that it arrived.
  State changes come from slash commands and from `workflow_advance` only. In `S7` the machine
  swallows a message; in `IDLE` a message starts the next round. Nowhere does the plugin ask
  "question or request?". Where that matters (`S3`, `S4`) the judgement is the agent's.
- **What moves the machine** — slash commands and `workflow_advance` move the machine; in `IDLE`
  any other message does. Each slash command is defined once in `commands.md`. A state's table says
  only where an accepted input leads. A slash command that does not apply is rejected with an error
  to the human, never silently ignored, and an error never changes the state. An interrupt changes
  nothing either: state, record and artifacts stay, and the next message is a message like any
  other. A slash command never reaches the model, so the plugin writes a line into the transcript.
  That line is how the agent learns that the slash command ran.
- **Busy turn** — the plugin refuses a state-changing slash command while a turn is running. The
  old state built the prompt in flight. The human waits or presses Esc. `/proceed n`, `/workflow
  improve` and `/workflow project` are the exceptions: each aborts the run first. A message is not
  a slash command and aborts nothing.

### IDLE

#### Context

**Purpose** — Entry point for the state machine only. Park the agent between iterations; the human decides between a full iteration and a
short circuit. Any input by the human changes to the next state so the agent can not act in this state by definition.

**Owner** — Human.

**Entered from** — `S7` without going to the other scope, or a switch into an idle scope:
`/workflow project`, and `/workflow improve` too. Arriving through a switch is a return in both
directions and writes nothing. In the workflow scope the badge reads `IDLE (WORKFLOW)`.

#### Rules

- The agent MUST NOT modify any file, or begin work before the human chooses the way to go.

| input | gate | effect |
|---|---|---|
| `/proceed` | `G0` | moves to `S1` |
| `/proceed q` | `G0` | moves to `S5` |
| any other message | `G0` | moves to `S1` |
| `/proceed s` | — | switches to the session holding the other scope's unfinished work |

**Rejection reasons**

- `/proceed n`: there is nothing to abandon.
- `/proceed s`: nothing is unfinished in either scope.
- `workflow_advance`: `IDLE` has no forward step.

### S1 ALIGNING

#### Context

**Purpose** — Reach a shared understanding of the intent before anything is written, so that no
solution answers a misunderstood problem.

**Owner** — Both. The agent asks and reports; the human moves the machine.

**Entered from** — `G0`, `G1`, `G2`, `G4` and `G6`, and a switch back into a paused `S1`, which
resumes the scope and waits for the human's first message.

**Guidelines** — ask, do not guess. Restate the intent and name the assumptions behind the
restatement. Keep asking until the requirement is unambiguous, then say so.

#### Rules

- The agent MAY ask questions, read the repo, propose options, state its own uncertainty and report
  status.
- The agent MUST NOT modify any file, including a spec.
- The agent SHOULD NOT sketch an implementation or start on the obvious parts.
- `G1` is the agent's own decision that the requirement is clear. It moves nothing: while the
  requirement is unclear the agent keeps asking.
- Arriving from `S3` with `workflow_advance` keeps the iteration: the plan is stuck, so the
  iteration pauses for the human.

| input | gate | effect |
|---|---|---|
| `/proceed` | `G2` | moves to `S2` |
| `/proceed q` | — | moves to `S5` |
| `/proceed n` | — | aborts the iteration held here, and stays in `S1` |
| `/proceed s` | — | switches to the session holding the iteration |

**Rejection reasons**

- `/proceed`: another session owns this scope's iteration.
- `/proceed`: the session holding the iteration is in `S6`, so the switch or close dialog opens
  instead.
- `/proceed n`: no open iteration.
- `workflow_advance`: a `G1` report is not a move.

### S2 SPEC DRAFTING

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
- The agent SHOULD NOT put code, a plan or an implementation detail in the spec.
- A message that questions the wording is answered by an edit in place, not by a reply.
- The human MAY edit a spec file by hand: the spec is the only artifact that the human and the
  agent both write. The agent SHOULD check for a hand edit at the start of every turn, because a
  missed edit means the agent works from a stale spec.
- Entering `S2` without already holding an iteration starts one: the plugin allocates the scope's
  next id and archives the previous iteration's plan in the same step.

| input | gate | effect |
|---|---|---|
| `/proceed` | `G3` | moves to `S3` |
| `/proceed n` | — | moves to `S1`; a plan left behind by a rework round trip is marked `aborted` |

**Rejection reasons**

- `/proceed q`: there is no short circuit out of a spec review.
- `workflow_advance`: no agent edge leaves `S2`.

### S3 PLANNING

#### Context

**Purpose** — Turn the approved spec into unambiguous technical steps. The plan keeps the agent
focused on the spec changes and on nothing else, at the quality the spec asks for. The archive
keeps it as context for a later iteration, if needed. The human does not read or review the plan.

**Owner** — Agent.

**Entered from** — `G3`, and `G5` when the plan could not be followed. A `G5` edge needs an
iteration of the session's own, so it never happens in a pass started at `G0`.

**Guidelines** — plan one iteration only, with steps that are concrete and verifiable. Verify the
plan is unambiguous before leaving `S3`. Do not plan beyond the spec: a plan that needs more than
the spec allows has found a spec gap. No frictionless shell is available before `S4`, so naming the
shell commands deferred to `S4` is good practice. Say what each outcome would implicate.

#### Rules

- The agent MAY modify the current scope's `PLAN.md` only: the template with `# Plan — iteration
  <id>` above it, written when the iteration started. The template belongs to the plugin definition
  and not to a scope. The agent MAY read anything.
- The agent MUST NOT modify code or the spec.
- The plan SHOULD define the quality gates the change must pass. A gate nothing states is a claim
  nobody checked.
- `G4` is the agent's gate and no one else's. It slows the agent down and makes the agent think; it
  is not a permission.

| input | gate | effect |
|---|---|---|
| `workflow_advance({ state: "S4" })` | `G4` | moves to `S4`: the plan is unambiguous |
| `workflow_advance({ state: "S1" })` | `G4` | moves to `S1`, handing the human the stuck plan; the plan stays on disk and the iteration stays open, paused and held |
| `/proceed n` | — | moves to `S1`; the unfinished plan is archived at the next iteration |

**Rejection reasons**

- `workflow_advance` to any target but `S1` and `S4`: only those two are exits.
- `/proceed` and `/proceed q`: the human has no gate here.

### S4 IMPLEMENTING

#### Context

**Purpose** — Do the planned work and prove it passes the agent tests, without expanding scope.

**Owner** — Agent.

**Entered from** — `G4`, once the plan is approved, and `G6` when a quick pass is allowed.

**Guidelines** — follow the plan. When done, report what changed, how it was verified, and what was
not run. Run the tests before leaving `S4`.

#### Rules

- The agent MAY edit any file under the current scope's root, run shell commands and run tests.
- The agent SHOULD NOT change the spec, or add or clean up what the plan does not contain.
- The agent SHOULD pass every quality gate the plan names before advancing to `S6`. A gate left
  unrun is work reported as done.
- The agent SHOULD advance to `S3` when the plan cannot be followed or is invalidated by a new
  finding, because the plan is what needs fixing then.

| input | gate | effect |
|---|---|---|
| `workflow_advance({ state: "S6" })` | `G5` | moves to `S6` |
| `workflow_advance({ state: "S3" })` | `G5` | moves to `S3` in the same turn on the same iteration; the plan is revised rather than abandoned |
| `/proceed n` | — | moves to `S1`, dropping the unfinished work |

**Rejection reasons**

- `workflow_advance({ state: "S3" })`: the session holds no iteration, so there is no plan to revise
  and no approved spec.
- `workflow_advance` to any other target: only `S3` and `S6` are exits.
- `/proceed` and `/proceed q`: the human has no gate here.
- `/proceed n`: the session holds no iteration, so none is marked and nothing is cleared.

### S5 QUICK PASS

#### Context

**Purpose** — A short circuit for small fixes that do not change the spec: no ceremony for a typo
or a cosmetic bug. The human still decides what is small.

**Owner** — Both; only the human decides that a short circuit is allowed.

**Entered from** — `G0` (small change), `S1` (the short circuit taken before a plan exists) or `G7`
(bug or cosmetic issue). None of them changes ownership: the pass keeps the iteration it arrived
with, or arrives without one.

**With an iteration** — a small fix inside the scope's still-open iteration. Id and plan are kept
(`G7`, and `S1` while the iteration is open). **Without one** — no iteration, no id, no plan (`G0`,
`S1` before an iteration is opened, and `G7` coming back from `S6` inside a quick pass).

**Guidelines** — keep it a conversation. Confirm the change is small and agreed before
implementation starts. If the change needs a spec or plan change, say so and hand the decision back
to the human.

#### Rules

- The agent MAY chat and read the repo. A quick pass starts no iteration, so it blocks nobody and
  is blocked by nobody.
- The agent MUST NOT modify any file. A quick pass produces no artifact: no spec, no plan.

| input | gate | effect |
|---|---|---|
| `/proceed` | `G6` | moves to `S4`, with the agreed change standing in for the plan, and nothing written on the way |
| `/proceed n` | `G6` | moves to `S1`; an iteration ends here, and a quick pass is dropped |

**Rejection reasons**

- `/proceed q`: the session is already in a quick pass.
- `workflow_advance`: a quick pass has no plan to advance.

### S6 MANUAL TEST

#### Context

**Purpose** — Make the human look at the result instead of trusting the agent's tests. This catches
the case where everything passes and the behaviour is still wrong. Chat stays available, so the human can ask how to test what was built.

**Owner** — Human.

**Entered from** — `G5`, once the implementation is complete.

**Guidelines** — wait. Be reachable and precise when asked, and do nothing until the human decides.

#### Rules

- The agent MAY answer questions, explain the change, point at where to look, and read code if
  asked. 
- The agent MUST NOT modify files, fix things proactively, or start new work
- The agent MAY advice how to scope the next iteration

| input | gate | effect |
|---|---|---|
| `/proceed` | `G7` | moves to `S7` |
| `/proceed q` | `G7` | moves to `S5` |
| `/proceed n` | — | moves to `S1`, ending the iteration if any |

**Rejection reasons**

- `workflow_advance`: no agent edge leaves `S6`.

### S7 FEEDBACK NOTES

#### Context

**Purpose** — Have the human reflect on the iteration — on what was built and on how the workflow
felt — before moving on. The notes are the human's own; nothing is managed or read by pi.

**Owner** — Human. No chat: the state is a dialog, not a conversation.

**Entered from** — `G7`, once the work works or a bigger change is wanted. The iteration, if there
is one, ends here, and one that wrote a plan gets `> completed <date>` under its heading. The file
stays until the next iteration starts.

**Guidelines** — stay out of the way; this is a reminder to the human, not a task for the agent.

#### Rules

- The agent MUST NOT act here: it modifies no file, and it is asked nothing.
- The iteration ends on entering `S7`. 
- The selector owns the input while it is open, so chat is unavailable rather than discouraged.

| input | gate | effect |
|---|---|---|
| *Work on the workflow* | `G8` | switches to the workflow scope |
| *Back to idle* | `G8` | moves to this scope's `IDLE` |

**Rejection reasons**

- the selector dismissed without a choice: the session stays, and the next typed input is swallowed
  and reopens the selector.
- `/proceed`: it reopens the selector and does not advance the state.
- `/proceed q`, `/proceed n` and `workflow_advance`: there is no free-text way out.
- `/workflow improve` while the workflow scope is already current: a noop with a warning.

### S8 REPAIR

#### Context

**Purpose** — Fix the plugin when the plugin cannot explain what it sees. Not a place to work: the
failsafe.

**Owner** — Both. A free session: chat and edits alternate freely.

**Entered from** — repair mode only, or `/workflow repair` from any state with no condition
required. A session that resumes with `S8` recorded is put back into repair mode. No state,
`workflow_advance` or iteration leads here.

**Iteration record** — none: repair mode writes no record and changes no scope's.

**Guidelines** — find the bug, fix the bug, and say what the agent changed. The human restarts pi
for the fix to take effect, and `/workflow disable` is the escape while the plugin is broken.

#### Rules

- The agent MAY modify anything inside `workflow/`, and run any shell command or use any tool available to pi. The agent MUST NOT permanently add a tool to the session it did not already have: added tools MUST be removed again when leaving S8.
- The agent SHOULD NOT touch the project outside `workflow/`.
- No input moves the session out of `S8`: the state has no exit, so it has no transition table. Restarting pi clears repair mode, which is the only other way out.

**Rejection reasons**

- every state-changing slash command and `workflow_advance`: refused.
- `/workflow repair`: the session stays, with a notice saying so.
- `/workflow disable`: still works, and it is the way out of a broken repair mode.

## Coordination

### One iteration at a time, per scope

#### Context

The plugin is loaded for this project only, so every session in the project shares one workflow,
made of two scopes. **Assumption:** every session is started in the project folder; a session
started elsewhere is out of scope of this spec.

There is no heartbeat and no unlock slash command: the file is the only state. **Assumption:** a
second pi process on the same folder shares the files and needs no further protocol.

Nothing protects two sessions from editing the same file, in one scope or across the boundary. The
open iteration protects its artifacts, not the working tree: the spec in flight, `PLAN.md`, the
archive and the human's hand-test of a planned change.

An iteration is what keeps two sessions out of each other's way. A scope holds one at a time, with
one id and one plan. The session that started an iteration owns it, and no other session owns it. A
quick pass owns none.

### A blocked session

#### Context

A session that wants to start an iteration while another session owns the one in that scope stays in
`S1` of that scope. `S1` is the only state a session can be blocked in, and blocking is per scope.

The blocked session has no id of its own and is not part of that iteration. Chat and normal `S1` work
stay available, and so does the other scope.

#### Rules

- The plugin warns human and agent, and answers `/proceed` with an error naming the holder, the
  state of the holder and the id.
- The plugin MUST enter repair mode when it detects multiple sessions in the same scope holding an iteration. Example: another session holds an iteration while the current session is in `S2`.
- When the holder is in `S6`, `/proceed` opens a dialog instead: *Switch to it* or *Close it and
  continue*. One keypress each, and dismissing the dialog changes nothing.
- *Close it* ends that session's iteration in that scope. The plan is
  archived unmarked at that scope's next start.
- The mark closes that session for that scope, and it lets the blocked session finish its move into
  `S2`.
- Reopened, that session's closed scope lands in `IDLE`, with a warning that the workflow was closed
  elsewhere. The old state and artifacts of the scope stay unused, and the other scope of that
  session keeps running.

*See also:* [Scopes](./workflow-scopes.md), [Operations](./operations.md).

## The iteration record

#### Context

Two sessions must agree on who owns an iteration without reading each other's memory. The state is a
file because a file is the only thing a second process can read. A session's own state is the other
half: it is the only state that exists while no iteration is open.

#### Rules

- The plugin MUST write the record when an iteration starts and clear it when the iteration ends.
  Nothing else clears it: exit, crash, kill, `/workflow disable`, a scope switch and a headless run
  leave it in place, so a dormant iteration is frozen, not freed.
- The record names the iteration's id, the owning session, that session's state and the start.
- The owning session writes the record. Every session in the scope reads it.
- One record exists per scope. `artifacts.md` holds its name and path.
- A session's own state lives as an entry in pi's session file, one state per scope, and the
  plugin keeps no file of its own for it.
- The record names the owning session's file, so another session can switch to it.
- `closed` tombstones live in the record of the scope whose `S6` dialog did the closing.

## What the agent sees

#### Rules
- The agent MUST know for every model request what is the current state and what that means for them. Therefore a dedicated section is injected into the model context.
- Where the record is this session's, the state the record holds is the truth for that scope. Where
  it is not, the session's remembered state is. Killing the terminal in `S3` and resuming later
  continues in `S3`.
- The section names the current scope, its root, the artifact paths of the current state, and the
  other scope with its state and iteration.
- `workflow_state` is a read-only tool, active in every state and in repair mode. It reports state,
  scope, the open iteration's id, purpose, permissions, valid slash commands and who owns the
  iteration, one line per scope. The `/workflow` slash command prints the same report. When anything
  looks inconsistent, this is how the agent finds out what is true, not the badge and not the human.
  While disabled the tool reports only that, the scope and the state it would resume in.

## Shell access

#### Rules

- The shell is free only in `S4` and `S8`. Everywhere else the agent has
  `bash_approved(command, purpose, why_safe)`. The agent names the exact shell command, says what it
  does, and says why it cannot modify anything out of scope. The human approves or denies with one
  keypress.
- **Asking is a last resort.** The agent SHOULD NOT call `bash_approved` for what `read`, `grep`,
  `find` or `ls` can produce. The tool exists for what is not on disk: an `npm` run, a `curl`
  request, the state of running processes.
- **Approval ends the work rather than starting it.** The agent does everything that does not
  depend on the output first. Approving then produces an answer instead of starting the real work.
  Afterwards the agent carries on in the same turn.
- The agent SHOULD NOT use `bash_approved` to bypass the purpose of the current state. For example trying to edit a spec in `S1`: instead wait until the human advances to `S2`.
- A read-only tool the human configured stays the human's. The plugin does not take the tool away
  where the shell is free. `/workflow disable` restores exactly the set the human configured.

## Pi UX

The state is shown via a badge on the editor's bottom border: right-aligned, flush with the terminal edge,
just below the input. Every state carries one disambiguating word next to the number. The words:
`IDLE`, `S1 (ALIGN)`, `S2 (SPEC)`, `S3 (PLAN)`, `S4 (IMPLEMENT)`, `S5 (QUICK)`, `S6 (TEST)`, 
`S7(NOTES)`, `S8 (REPAIR)`. The word is bold and colour-coded: accent in `S1`–`S3` and `S5`, success
in `S4`, warning at `S6`. Repair mode and a block by another session are errors. Being blocked is
colour only, with no marker character. The badge costs no extra line.

In the three states where an iteration can be live (`S4`–`S6`), a session that owns no iteration
**in the current scope** is in a quick pass, and the badge says so: 
`S4 (IMPLEMENT · NO ITERATION)`. The badge announces the absence in text rather than in another colour. Outside 
`S4`–`S6` having no iteration is normal and unmarked. Scope markers are in the scopes file.

## Slash commands

The slash commands, the dialogs, the key and the handover line: [`commands.md`](./commands.md).
