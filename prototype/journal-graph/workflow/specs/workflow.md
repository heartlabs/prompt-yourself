# Workflow

This folder contains a pi plugin to support a specific workflow for agentic coding. While working on the prototype (see parent folder) we are also working on this plugin and defining and refining the workflow and respective plugin. At some point we can move it to its own repo but for now it lives here.

The workflow and the plugin exists to solve two problems
1. Help the human to keep discipline. It's easy to give in to the temptation to just "vibe code" for quick dopamine hits - but at the same time lose control of what is created and turn off their brain. The workflow should make sure the human regularly reflects on how it is going and make sure they are still clear about their intent.
2. Help the agent to stay in bounds - i.e. stop them from coding away if we are still in the planning phase or implement something that was not asked.

The plugin is implemented as a state machine. The agent is always aware of the current state and has state-specific instructions. Also we will disable some tool calls in some states. E.g. in S1 the agent can not modify any files, in S3 they can ONLY modify the PLAN, no other file, ...

The machine runs in a **scope**: the project or the plugin. Everything about scopes — the two roots, what each one owns, how a session switches between them, the boundary between them and what a session stores per scope — is in [`workflow-scopes.md`](./workflow-scopes.md). This file is the machine that runs in either of them. Where the two disagree about the scope model, that file wins; about a state, this one.

Because the plugin is developed in the workflow scope, it is governed by the workflow it implements: the same states, the same gates, and its own iterations and spec.

## Mermaid Diagram

This is a complete overview of all states and all possible state transitions, for **one scope**. The other scope runs its own copy of the same machine.

```mermaid
flowchart TD
    classDef human fill:#A0C4FB,stroke:#6A8BBF,color:#14315E
    classDef agent fill:#B3E65F,stroke:#84AC43,color:#2F440B
    classDef both fill:#FFE86D,stroke:#CBB333,color:#574900
    classDef gateH fill:#FFFFFF,stroke:#6A8BBF,color:#14315E
    classDef gateA fill:#FFFFFF,stroke:#84AC43,color:#2F440B

    subgraph legend [Legend]
        direction LR
        l1["State owned by Human"]:::human
        l2["State owned by Agent"]:::agent
        l3["State owned by Human and Agent"]:::both
        l4{{"Gate decided by Human"}}:::gateH
        l5{{"Gate decided by Agent"}}:::gateA
    end

    idle(["IDLE: waiting for Human"]):::human
    g0{{"G0 Human decides: full iteration or short circuit?"}}:::gateH

    align["S1 ALIGNING: chat until clear"]:::both
    g1{{"G1 Agent decides: all clear?"}}:::gateA
    g2{{"G2 Human decides: agree it is clear?"}}:::gateH

    specw["S2 SPEC DRAFTING: agent writes spec"]:::agent
    g3{{"G3 Human decides: spec review"}}:::gateH

    plan["S3 PLANNING: agent writes plan"]:::agent
    g4{{"G4 Agent decides: plan unambiguous?"}}:::gateA

    impl["S4 IMPLEMENTING: agent writes code and agent-tests"]:::agent
    g5{{"G5 Agent decides: can follow plan and tests pass?"}}:::gateA

    quick["S5 QUICK PASS: chat about small change"]:::both
    g6{{"G6 Human decides: short circuit allowed?"}}:::gateH

    mtest["S6 MANUAL TEST: human tests result"]:::human
    g7{{"G7 Human decides: test outcome"}}:::gateH

    notes["S7 FEEDBACK NOTES: implementation and workflow learnings"]:::human
    g8{{"G8 Human decides: work on the workflow?"}}:::gateH

    idle --> g0
    g0 -->|Human: new iteration| align
    g0 -->|Human: small change| quick

    align -->|Agent reports status| g1
    g1 -->|Agent: still unclear, ask more| align
    g1 -->|Agent: believes all clear| g2
    g2 -->|Human: disagrees, corrects| align
    g2 -->|Human: OK write spec| specw

    specw -->|Agent: spec delivered| g3
    g3 -->|Human: approved or edited manually, proceed| plan

    plan -->|Agent: plan drafted| g4
    g4 -->|Agent: spotted something unclear| align
    g4 -->|Agent: plan approved| impl

    impl -->|Agent: work done| g5
    g5 -->|Agent: cannot follow plan| plan
    g5 -->|Agent: implementation complete| mtest

    mtest --> g7
    g7 -->|Human: bug or cosmetic change| quick
    g7 -->|"Human: works as intended OR bigger change"| notes

    quick --> g6
    g6 -->|Human: OK proceed| impl
    g6 -->|Human: needs new iteration| align

    notes --> g8
    g8 -->|Human: yes, optional| away(["leave this scope: /workflow improve or /workflow project"]):::both
    g8 -->|Human: no, ready for next feedback round| idle
```

Two of its edges belong to the agent: `G4 → S1` and `G5 → S3`. `workflow_advance` names its target (`{ state: "S1" }`, `{ state: "S4" }`, …), so the agent has no way around a gate but can take either of the two edges a state actually offers; any other target is an error. `G5 → S3` needs an iteration of the session's own: a pass started at `G0` has no approved spec and no plan, so that edge is refused there, and an iteration only ever starts at `S2`. That also keeps the table short if another agent-owned edge is ever needed: it is a row in `ADVANCE_EDGES`, not a new tool. `G3` has a single exit for the same reason: a spec that needs rework is reworked in `S2` itself, so there is no edge back to `S1` to draw.

The diagram is the decision flow within a scope, not the command surface. Four things are deliberately not drawn: `/proceed n` adds an edge from every state in `S1`–`S6` back to `S1` (abandon the current pass), a scope switch leaves the current scope from **every** state (see the scopes file), `S8` exists only as repair mode and is entered from no state at all, and a session that another one has blocked simply stays where it is. All four are in Coordination.

## Artifacts

Everything below is **per scope**: each scope writes its own copy under its own root, and the scopes file has the table.

- **`specs/*.md`** — the scope's specs: every `.md` file directly inside its `specs/`, and nothing else in there. Specs are living documents and are **not bound to an iteration** — no id, no current-spec field, no archive. `S2` may create and edit them; git is their history. This file is the workflow scope's spec, at `workflow/specs/workflow.md`.
- **`PLAN.md`** — the plan of the scope's open iteration and nothing else. Written from the template when an iteration starts, marked when it ends (see Ending an iteration). `S3` may edit it.
- **`archive/PLAN-<id>.md`** — one file per iteration that wrote a plan, moved there when the next iteration of that scope starts. It carries a status line — `> completed <date>` or `> aborted <date>` — when the iteration ended at `S7` or by `/proceed n`; an ending that runs no code leaves it unmarked, which is what an unfinished plan looks like in the archive. Nothing reads it; it exists for the human.
- **Spike artifacts** — a spike iteration deviates in three places: its spec is `specs/<topic>-spike.md` and temporary, the agent should copy it to `archive/<topic>-spike.md` when the iteration ends, and throwaway code lives in `spike-scratch/` at the scope root, which the plugin deletes when the iteration ends. The pattern is [`spike-iterations.md`](./spike-iterations.md).
- **`workflow/templates/PLAN.md`** — the empty plan an iteration starts from, part of the workflow definition like this file and **not** per scope. The plugin writes `# Plan — iteration <id>` above its content.
- **The iteration record file** — `<agent-dir>/workflow/<project-slug>.<scope>.json`, next to the sessions and outside the repository. One file per scope, because a scope is the unit of work and no file ever holds another scope's iteration. It *is* the iteration: id, owner, state, start; plus the `closed` and `focus` marks. A file at any other name is not a record path: it is not read, not renamed and not treated as an inconsistency.
- **The request trace** — `<agent-dir>/workflow/<project-slug>.requests.jsonl`, one file per project and not per scope. Every line carries the scope it was written in. It never reaches the model.

## States

Conventions used below:

- **Owner** — *Human*: the agent waits, it only answers when asked. *Agent*: the agent acts and moves the state machine itself. *Both*: free conversation, the human moves the state machine.
- **Gates** (`G0`–`G8`) are decision points, not states. Each is documented as the exit condition of the state before it, together with who is allowed to pass it.
- **Permissions** are principles, not a tool list: they state what may change on disk. The mapping to enabled/disabled tools is a plugin detail (see Pi UX).
- **Command execution** — shell access is free only in `S4` and `S8`. In `IDLE`, `S1`, `S2`, `S3`, `S5`, `S6` and `S7` the agent must propose the exact command for human approval before it runs (see Coordination).
- **Read-only discovery** — looking around is not a command: pi's read-only tools `grep`, `find` and `ls` are active exactly where the shell is gated. They cannot write, so they grant nothing `read` does not already allow; where the shell is free they are not added, because the shell covers them.
- **Enforcement** — disk permissions are hard: the tool is removed and the `tool_call` guard refuses it anyway. Everything else in a state prompt (scope, order, what to report) is a convention, not a mechanism.
- **No inferred intent** — the machine never judges what a message *means*, only that it arrived. A message moves the state machine nowhere in `S1`–`S6`: state changes come from commands and from `workflow_advance` only. In `S7` a message is swallowed; in `IDLE` it starts the next round. No rule anywhere asks "is this a question or a request?" — where that distinction matters (`S3`, `S4`) it is the agent's judgement, not the machine's.
- **Pass** — one run of work through the machine. An **iteration** is a pass with an open iteration record; a **quick pass** is one without. Gates are *passed*; that is the verb, not this noun.
- **Iteration** — one pass through `S2`–`S6` of one scope, identified by an integer starting at 1 **in that scope**. It starts when a session enters `S2` without already holding one there, and ends at `S7` or at `/proceed n`. A quick pass started at `G0` is not an iteration and holds no iteration record; one entered at `G7` keeps whatever record the pass already has — inside an iteration it is a small fix, inside a quick pass it stays a quick pass. The record is held for exactly as long as an iteration is open, so "one iteration at a time" and "one iteration record" are the same statement, per scope — and a session holding no record for a scope is in no iteration there. A session may hold an open iteration in each scope at once. What an iteration leaves on disk is in Artifacts.
- **Transitions** — what moves the machine: `/proceed`, `/proceed q`, `/proceed n`, `/proceed s`, `workflow_advance` from the agent, and — in `IDLE` only — any other message from the human. `/proceed` is the forward step at every human gate except `G8`, which the `S7` selector decides. `/proceed q` short-circuits at `G0` and `G7`. `/proceed n` abandons the current scope's pass → `S1`: an iteration has its plan marked `aborted` and its record cleared, a pass without an iteration (only possible in `S4`–`S6`) is simply dropped, and nothing in the other scope is touched. It is valid in `S1`–`S6`, and in `S1` only while an iteration is open. `/proceed s` switches to the session owning the current scope's iteration, in every state: a noop with a warning when that session is the current one, an error when nothing is unfinished. A command that does not apply in the current state is rejected with an error to the human — nothing is silently ignored, and an error never changes the state. `workflow_advance` exists only in `S3` and `S4`, the two exits where no human decides. It names its target state, and only the targets listed in the state prompt are accepted: from `S3` that is `S1` (`G4`, something out of spec) or `S4`; from `S4` it is `S3` (`G5`, cannot follow the plan) or `S6`. Omitting the target takes the forward step. An unknown target is an error and moves nothing — the tool never becomes a jump anywhere. An interrupt moves nothing: the state stays, the iteration record stays held and the artifact stays on disk, and the next message is conversation like any other. A command never reaches the model, so a state change it makes is written into the transcript for the agent, and some of those lines start a turn (see Handover).
- **Busy turn** — a command that would change the state is refused while a turn is running: the prompt in flight was built for the old state, so applying it would leave the agent acting on instructions that no longer hold. The human waits or presses Esc. A message is not a command: it aborts nothing, and what pi does with input typed while a turn runs is pi's own. `/proceed n`, `/workflow improve` and `/workflow project` are the exceptions — "abort" and "go elsewhere" stop the run first.
- **Scope switch** — `/workflow improve` and `/workflow project` move the session to the other scope from any state without moving the state machine, and **neither starts a turn**: they hand the agent nothing, so its next turn is whatever the human says next. The two are one switch in both directions, and only the scope they name differs. A switch aborts a running turn first. The rest — the line a switch writes, `IDLE` included, and which state each scope comes back in — is in the scopes file.
- **Workflow switch** — `/workflow disable` turns the state machine off for the current session: tools are restored and nothing governs until it is switched back on. `/workflow enable` turns it back on. Disabling is never blocked, it is not persisted — a restart re-enables the workflow — and it writes neither the iteration record nor the session record, so re-enabling or resuming returns the session exactly where it was (see Turning it off). `S8` is repair mode only and is not reachable by command.

### IDLE

**Purpose** — Park the agent between iterations and force the human to pick the road: a full iteration or a short circuit.

**Owner** — Human.

**May** — wait. Answer questions and read the repo if the human asks.

**Must not** — modify any file, or begin work without being told which road to take.

**Entered from** — `S7` without going to the other scope, or a scope switch into an idle scope: `/workflow project`, and `/workflow improve` too, because a switch into `IDLE` leaves it `IDLE`.

**Exit** — `G0` (human): full iteration → `S1`, small change → `S5`.

**Transitions** —

- `/proceed` → `S1`.
- `/proceed q` → `S5`.
- `/proceed n` → error: there is nothing to abandon — `/proceed` is already the way out.
- `/proceed s` → switch to the session owning the current scope's iteration, or an error if nothing is unfinished.
- any other message → `S1`. While idle there is no distinction between "opening a conversation" and "starting the next round": the first thing the human says is the go.
- `workflow_advance` → not available.
- no input → stays.
- `/workflow improve` / `/workflow project` → the other scope, without moving this one. Arriving here through a switch is a **return**, in both directions: it writes nothing and starts nothing. While the workflow scope is the current one the badge reads `IDLE (WORKFLOW)`.

### S1 ALIGNING

**Purpose** — Reach a shared understanding of the intent before anything is written. Prevents the agent from specifying or building a solution to a problem that was misunderstood.

**Owner** — Both.

**May** — ask questions, read the repo, propose options, state its own uncertainty, report status.

**Must not** — modify any file, including a spec. No implementation sketches, no "I'll just start on the obvious parts".

**Entered from** — `G0` (full iteration), `G1` (still unclear), `G2` (human disagrees), `G4` (plan spotted something unclear), `G6` (quick pass was not enough), or a switch back into a paused `S1` — a switch starts no turn, so that resume waits for the human's first message, exactly as `G0` does.

**Guidelines** — Ask, do not guess. Reflect the intent back in your own words and name your assumptions out loud. Keep asking until the requirement is unambiguous, then say so.

**Exit** — `G1` (agent): still unclear → stay and ask more; believes all clear → `G2`. `G2` (human): disagrees or corrects → stay; agrees → `S2`.

**Transitions** —

- `/proceed` → `S2`, passing `G2`. If another session owns this scope's iteration this instead errors, or opens the switch/close dialog when the holder is in `S6` (see Coordination).
- `/proceed s` → switch to the session owning the current scope's iteration, or an error if nothing is unfinished.
- `/proceed q` → error: the quick pass is entered only from `IDLE` or `G7`.
- `/proceed n` → abort the iteration this session holds in this scope: a plan it wrote is marked `aborted`, the record is cleared, and the session stays in `S1`. An error when no iteration is open — there is nothing to abort.
- any other message → stays. Corrections and new doubts are the normal content of this state.
- `workflow_advance` → not available. `G1` is a report, not a transition — it moves nothing without the human.
- no input → stays.
- `/workflow improve` / `/workflow project` → the other scope, aborting the turn in flight.

### S2 SPEC DRAFTING

**Purpose** — The spec is one of the main artifacts of the project, equally if not more important than the code or the working program. It contains the main expectations and requirements of the human to the program and is the main source of truth for requirements and context. Also it will be the only part of this prototype that survives as the code is throw-away. Working on the spec means working on understanding the problem we want to solve. If we can agree on the spec change this is a clear signal that you are ready to decide on technical details before implementation.

**Owner** — Agent.

**May** — modify any `.md` file directly under the current scope's `specs/`. Creating one is allowed, deleting is not. Read anything.

**Must not** — touch any other file. No code, no plan, no implementation details in the spec.

**Entered from** — `G2` (human agreed it is clear). This is where an iteration starts: the scope's iteration record is acquired and its id allocated.

**Guidelines** — Write only what was agreed in `S1`. No new scope, no solution design, no hedging. Concise. If you need a decision to write the spec, ask instead of inventing one.

**Exit** — `G3` (human): approved or edited by hand → `S3`. Rework is not an exit: a spec that still needs changes is changed here, in this state.

**Transitions** —

- `/proceed` → `S3`, passing `G3`. Editing a spec by hand is part of approving it, and still needs the `/proceed`.
- `/proceed q` → error: no short circuit out of a spec review.
- `/proceed n` → `S1` (abort: the record is cleared; a plan of this iteration — which only a rework round trip can have produced — is marked `aborted`). The spec edits made so far stay in the scope's `specs/`; the notice asks the human to note what is still unimplemented.
- `/proceed s` → noop with a warning: this session owns this scope's iteration.
- any other message → stays. Deliberately undifferentiated: a question about the wording and a request to change it are the same thing here, and the answer to both is an edit in place. No agent edge leaves `S2`, so `/proceed n` is the only way back to `S1` — and it aborts the iteration.
- `workflow_advance` → not available. `G3` is a human gate.
- no input → stays.
- `/workflow improve` / `/workflow project` → the other scope, aborting the turn in flight.

### S3 PLANNING

**Purpose** — Turn the approved spec into unambiguous technical steps. Bounds the work of `S4` and makes the implementation auditable afterwards.

**Owner** — Agent.

**May** — modify the current scope's `PLAN.md` only. Read anything. It starts as the template with `# Plan — iteration <id>` above it, written by the plugin when the iteration started.

**Must not** — modify code or the spec.

**Entered from** — `G3` (spec approved), `G5` (could not follow the plan — needs an iteration of the session's own, so never from a pass started at `G0`).

**Guidelines** — Plan one iteration only. Steps must be concrete and verifiable. Do not plan beyond the spec — if the plan needs more than the spec allows, you have found a spec gap: say so and take the work back yourself with `workflow_advance({ state: "S1" })`. Verify your own plan before writing the iteration record it is unambiguous. The plan may also name bash commands the work needs — including one deferred from an earlier state — and what each possible outcome would implicate, so `S4` can act on them without stopping to ask.

**Exit** — `G4` (agent): something unclear or out of spec → `S1`, which passes the human the plan that is now stuck; plan unambiguous → `S4` and implement it. This is an agent-only gate: it exists to make you slow down and think, not to ask permission.

**Transitions** —

- `workflow_advance({ state: "S4" })` → `S4`, passing `G4`.
- `workflow_advance({ state: "S1" })` → `S1`. The plan stays on disk, the iteration stays open — paused, still held by this session — and no turn is started: the agent is already in one. It says the plan cannot be finished, not that it is finished, and it is the only way back that keeps the iteration open.
- any other `workflow_advance` target → error: only `S1` and `S4` are exits from here.
- `/proceed`, `/proceed q` → error: the human has no gate here; only you can leave this state.
- `/proceed n` → `S1` (abort: the unfinished plan is marked `aborted` and the record cleared; the file is moved to the scope's `archive/` when the next iteration starts).
- `/proceed s` → noop with a warning: this session owns this scope's iteration.
- any other message → stays. A message reaches you mid-plan or after a resume, and the state does not change. Whether it means the plan must change is your judgement, not the machine's: if it cannot be finished as specified, take the work back with `workflow_advance({ state: "S1" })`. An interrupt moves nothing either: the state stays, the record stays held, and the unfinished plan stays on disk.
- no `workflow_advance` → stays. Not finishing the plan is not a transition.
- `/workflow improve` / `/workflow project` → the other scope, aborting the turn in flight.

### S4 IMPLEMENTING

**Purpose** — Do the planned work and prove it passes the agent tests, without expanding scope.

**Owner** — Agent.

**May** — edit any file under the current scope's root, run commands, run tests. The project scope's root is the repository minus `workflow/`, which belongs to the workflow scope.

**Must not** — change the spec, add anything the plan does not contain, skip verification, or start cleanup that was not requested.

**Entered from** — `G4` (plan approved), `G6` (quick pass allowed).

**Guidelines** — Follow the plan. If you cannot follow it, stop and say so instead of improvising, and go back with `workflow_advance({ state: "S3" })` — the plan is the thing that needs fixing. If the tests cannot pass as planned, that is a plan problem too. When done, report what changed, how it was verified, and what was not run. If you hold no iteration — a pass started at `G0` — there is no plan and no approved spec: the change agreed in `S5` stands in for it, nothing else is in scope, and `S4` → `S3` is refused. If it turns out to need planning, say so and stop; the human decides with `/proceed n`. Inside an iteration — including a small fix that came back through `S6` → `S5` — the plan is yours and `S4` → `S3` is available. In the workflow scope the code you edit is the plugin governing this session: run the tests before you leave the state, and expect a `/reload` to resume the state rather than end it.

**Exit** — `G5` (agent): cannot follow the plan → `S3`; work complete and agent tests pass → `S6`. The `S3` edge needs an iteration of the session's own: a pass started at `G0` has no plan to revise.

**Transitions** —

- `workflow_advance({ state: "S6" })` → `S6`, passing `G5`.
- `workflow_advance({ state: "S3" })` → `S3`. Same iteration record, same session, same turn: the iteration stays open and the plan is revised rather than abandoned. Without an iteration this is an error, not a move — there is no plan to revise and no approved spec — so say the change needs a full iteration and stop; the human decides with `/proceed n`.
- any other `workflow_advance` target → error: only `S3` and `S6` are exits from here.
- `/proceed`, `/proceed q` → error: the human has no gate here.
- `/proceed n` → `S1` (abandon the pass: the unfinished implementation is dropped, the plan marked `aborted` and the record cleared — or, without an iteration, nothing is marked and nothing is cleared).
- `/proceed s` → switch to the session owning the current scope's iteration, or an error if nothing is unfinished. In an iteration of your own that is a warning: you are already there.
- any other message → stays, exactly as in `S3`: a message is conversation. Whether it means the plan has to change is your judgement — say so and go back with `workflow_advance({ state: "S3" })`.
- no `workflow_advance` → stays. Working, testing and fixing are all inside this state.
- `/workflow improve` / `/workflow project` → the other scope, aborting the turn in flight.

### S5 QUICK PASS

**Purpose** — A short circuit for small fixes that do not change the spec. Avoids the full ceremony for a typo or a cosmetic bug while keeping the human in control of what is "small".

**Owner** — Both. Only the human decides that a short circuit is allowed.

**May** — chat, read the repo. A quick pass takes no iteration record, so it can run while another session holds one — in this scope or the other.

**Must not** — modify any file. Produces no artifact: no spec, no plan.

**Entered from** — `G0` (human chose a small change) or `G7` (human found a bug or a cosmetic issue). Entering `S5` changes nothing about ownership: the pass keeps the iteration record it arrived with, or arrives without one. What `S4` → `S3` and `/proceed n` do here follow from that record, not from the gate:

- **With a record** — a small fix inside the scope's iteration that is still open: the record and its id are kept, and so is the plan. This is the `G7` case.
- **Without one** — a pass with no iteration: no record, no id, no plan. This is the `G0` case, and also `G7` coming back from `S6` inside a quick pass.

**Guidelines** — Keep it a conversation. Confirm the change is small and agreed before implementation starts. If it turns out to need a spec or plan change, say so and hand the decision back to the human.

**Exit** — `G6` (human): proceed → `S4` with the agreed change standing in for the plan; needs a full iteration → `S1`.

**Transitions** —

- `/proceed` → `S4`, passing `G6`. Nothing is written on the way: entering `S5` neither writes nor clears an iteration record, so the pass keeps whatever it came with.
- `/proceed q` → error: already in a quick pass.
- `/proceed n` → `S1` (`G6`: needs a full iteration). With an iteration record the iteration ends here: its plan is marked `aborted` and the record cleared. Without one there is nothing to end and nothing to archive — the pass is simply dropped.
- `/proceed s` → switch to the session owning the current scope's iteration, or an error if nothing is unfinished. In an iteration of your own that is a warning: you are already there.
- any other message → stays. This is a conversation: the fix gets described here, so chat cannot be the signal for leaving.
- `workflow_advance` → not available.
- no input → stays.
- `/workflow improve` / `/workflow project` → the other scope, aborting the turn in flight.

### S6 MANUAL TEST

**Purpose** — Make the human actually look at the result instead of trusting the agent's tests. Catches the case where everything passes and the behaviour is still wrong.

**Owner** — Human.

**May** — answer questions, explain the change, point at where to look, read code if asked.

**Must not** — modify files, fix things proactively, or start new work. Do not argue with the verdict.

**Entered from** — `G5` (implementation complete).

**Guidelines** — Wait. Be reachable and precise when asked, but do nothing until the human decides.

**Exit** — `G7` (human): bug or cosmetic issue → `S5`; works as intended or a bigger change is wanted → `S7`.

**Transitions** —

- `/proceed` → `S7` (`G7`: it works, or a bigger change is wanted).
- `/proceed q` → `S5` (`G7`: bug or cosmetic issue). Nothing is written: the record, if there is one, comes along and the iteration stays open, so this pass can still go back to planning with `S4` → `S3`. Arrived without one — a quick pass that reached `S6` — it stays a quick pass and `S4` → `S3` is still refused.
- `/proceed n` → `S1` (abandon the pass — an iteration's plan is marked `aborted`, its record cleared and freed for any session waiting on it; a quick pass is simply dropped).
- `/proceed s` → switch to the session owning the current scope's iteration, or an error if nothing is unfinished. In an iteration of your own that is a warning: you are already there.
- any other message → stays. Chat stays available here so the human can ask how to test what was just built.
- `workflow_advance` → not available.
- no input → stays.
- `/workflow improve` / `/workflow project` → the other scope, aborting the turn in flight.

### S7 FEEDBACK NOTES

**Purpose** — Have the human reflect on the iteration — both on what was built and on how the workflow felt — before moving on. The notes are the human's own; nothing is managed or read by pi.

**Owner** — Human. No chat: the state is a dialog, not a conversation.

**May** — be asked nothing. The agent does not act.

**Must not** — modify files, or treat this as a chance to sneak in fixes.

**Entered from** — `G7` (result works or a bigger change is wanted). The iteration, if there is one, ends here.

**Guidelines** — Stay out of the way. This is a reminder to the human, not a task for the agent.

**Exit** — `G8` (human): work on the workflow → the workflow scope; nothing to improve → `IDLE` of this scope.

**Transitions** —

- On entering the state, print the reminder and open a selector with two options: *Work on the workflow* and *Back to idle*. The selector owns the input while it is open, so chat is unavailable rather than merely discouraged.
- *Work on the workflow* → the same switch as `/workflow improve` (a noop with a warning in the workflow scope itself). *Back to idle* → `IDLE` of the current scope. There is no free-text way out of this state, and `/proceed` does not advance it.
- Entering also clears the scope's iteration record and, if the iteration wrote a plan, writes `> completed <date>` into it. The file itself stays until the next iteration of that scope starts.
- No command leaves the state: `/proceed q` and `/proceed n` → error, `/proceed s` switches to the iteration record holder or errors when nothing is unfinished.
- Dismissing the selector without choosing keeps the session in `S7` — nothing is open at that point, in particular not the selector. The next typed input is swallowed and reopens it, and `/proceed` reopens it too.
- `workflow_advance` → not available.

### S8 REPAIR

**Purpose** — Fix the workflow plugin when the plugin cannot explain what it sees. It is not a place to work: it is the failsafe.

**Owner** — Both. A free session: chat and edits alternate freely.

**May** — modify anything inside `workflow/`, run any command. Those tools are always there, whatever the session's baseline says: repair mode lends `edit`, `write` and the free shell for as long as it lasts, and records nothing — the loan ends with the mode, and entering it can never hand a session a tool it did not already have.

**Must not** — touch the project outside `workflow/`, or expect a normal workflow here.

**Entered from** — repair mode only, and repair mode has two entries: an inconsistency the plugin cannot explain (see Coordination), or the human asking for it with `/workflow repair`, from any state and with no condition required. A session that resumes with `S8` recorded is put back into repair mode. There is no agent path — no state, no `workflow_advance` and no iteration leads here.

**Iteration record** — none. `S8` can hold no iteration: repair mode leaves the recorded state of both scopes untouched, so a record never names `S8` — and one that does is itself an inconsistency.

**Guidelines** — Find the bug, fix it, say what you changed. The human restarts pi for the fix to take effect.

**Exit** — none. Restarting pi clears repair mode; `/workflow disable` is the escape while it is broken.

**Transitions** —

- Every state command and `workflow_advance` is rejected: `/proceed`, `/proceed q`, `/proceed n`, `/proceed s`, `/workflow improve`, `/workflow project`.
- any other message → stays.
- `/workflow repair` → stays: already in repair mode, and the notice says so.
- `/workflow disable` still works: it is never blocked, and it is the way out of a broken repair mode.
- Nothing else leaves the state.

## Coordination

The plugin is loaded for this project only, so every session in it shares one workflow, made of two scopes. It applies where `.pi/settings.json` does — the project folder, which is also the parent of `workflow/`. **Assumption:** every session is started in that folder; a session started elsewhere is out of scope of this spec.

### One iteration at a time, per scope

- An iteration is one pass through `S2`–`S6` of one scope, identified by an integer from 1 in that scope. Each scope has at most one open iteration, with exactly one iteration record: one file naming the id, the session, its state and when it started, written for exactly as long as the iteration is open.
- A session may hold an open iteration in **both** scopes at once. They are independent in everything: ids, records, plans, endings, blocking. `/proceed n` ends the current scope's pass only.
- **Written** only when a session starts an iteration in a scope, that is when it enters `S2` without already holding one there; a rework round trip (`S3` → `S1` → `S2`) still owns the iteration and starts nothing. Nothing else writes it: a quick pass never does, so the record always names an iteration and its id is a number.
- **Starting** an iteration — an id is allocated — is one locked transaction with ending the previous one of that scope: move its plan to the scope's archive, write the template, write the record. It runs on `S2` entry without a record, and nowhere else.
- **Kept** across every move inside `S1`–`S6` and across scope switches, recording where the session is. Trips back to `S1` no longer clear it: the iteration is paused, not over.
- **Cleared** only when the iteration ends — `S7`, `/proceed n` — or when it is closed backstage. Never by exit, crash, kill, `/workflow disable`, a scope switch, a headless run or any other way of turning the plugin off: inertness never touches the file, so a dormant iteration is frozen, not freed.
- The record belongs to the session file, not the process: kill the terminal in `S3` and resuming that session later continues in `S3`. Clearing it on exit would make resuming either fail or race.
- **The iteration record is authoritative for the session that owns it, in its scope.** `session_start` and `/workflow enable` resolve each scope the same way: the record's state when the record is this session's, the state persisted in the session record otherwise. A record naming `S7`, `S8` or `IDLE` means the plugin has a bug, and so does a session in `S2` or `S3` whose record another session owns — see Repair mode.
- The id is never reused **within a scope**: a new iteration takes an id that collides with no plan already on disk or in that scope's `archive/`. Ids may have gaps; how the next id is derived is an implementation detail. The two scopes number independently.
- There is no heartbeat and no unlock command: the file is the only state, and it is cleared only by ending the iteration or by closing backstage. **Assumption:** a second pi process on the same folder shares the same files and needs no further protocol.

### A quick pass beside an iteration

- Because a quick pass never takes an iteration record, it can run while an iteration is open — in either scope, in either order. A session may enter `S5`, and from there `S4` and `S6`, while another session owns the iteration; and another session may start an iteration while a quick pass is running. Neither blocks the other, and a quick pass is the only way to do work without an iteration.
- Whether a session in `S4` or `S6` is inside an iteration is exactly whether that scope's record is its own. There is no second flag: `workflow_state` and the state prompt name the iteration when the session owns it for the current scope, and say nothing when it does not.
- Nothing protects two sessions from editing the same file — not in one scope and certainly not across the boundary. The iteration record protects the iteration's artifacts — the spec in flight, `PLAN.md`, the archive and the human's hand-test of a planned change — not the working tree.
- The two entries into `S5` are not the same, and the record is what tells them apart: without one the pass owns nothing and `S4` → `S3` is refused; with one the iteration is still open, so its plan can be revised and `/proceed n` ends it. `G0` always arrives without a record and `G7` brings the one the pass had — a quick pass that reached `S6` brings none. `S5` stays one state with one badge word.

### Ending an iteration

- The plugin writes at most one line into a scope's `PLAN.md` and moves the file at most once.
- `S7` writes `> completed <date>` directly below the plan's heading; `/proceed n` writes `> aborted <date>`. Both release the record and leave the file where it is. Every other ending — `/workflow disable`, a closed terminal, a crash, a scope switch — writes nothing at all, so an absent status line means unfinished.
- The **move** happens at the start of the next iteration of that scope, not at the end: starting an iteration renames a `PLAN.md` that is not the template to `archive/PLAN-<old id>.md`, then writes the template with `# Plan — iteration <new id>`. That is the only place the plugin writes `PLAN.md`, and it is why an ending that runs no code cannot lose a plan — it is archived later, unmarked.
- Between iterations a scope's `PLAN.md` therefore holds the last iteration's plan, marked or not; while an iteration is open it holds that iteration's plan and nothing else.
- An iteration that wrote no plan leaves no archive file. Ids are allowed to have gaps: the number counts iterations, the archive holds the plans that existed.
- Specs are never archived. `/proceed n` leaves the scope's `specs/` exactly as it is, because the human already decided those requirements; the notice asks the human to note the ones not yet implemented as TODO, and the plugin keeps no spec state of its own.
- An existing file at the archive target, a failed move or a failed template write is not worked around: it enters repair mode with the path in the notice.

### A blocked session

- A session that wants to start an iteration while another owns the one in that scope stays in `S1` **of that scope**: warning visible to the human and to the agent, chat and all normal `S1` activity still available, and `/proceed` answered with an error naming the holder, its state and the iteration id. `S1` is the only state a session can be blocked in, and being blocked in one scope does not block the other — a blocked session can go and work in the other scope. A blocked session is not part of that iteration and has no id of its own.
- When the holder is in `S6`, `/proceed` opens a dialog instead: *Switch to it*, or *Close it and continue*. One keypress each; dismissing it changes nothing.
- *Close it* clears that scope's record — ending that session's iteration there, whose plan is archived at that scope's next start, unmarked — marks that session as closed **for that scope**, and lets the blocked session finish its own transition into `S2`. If the closed session is opened again, that scope lands in `IDLE` with a warning that its workflow was closed elsewhere — its old state and artifacts are not reused — while its other scope keeps running. A turn that is already in flight gets there too: the mark is read before its next tool call or model request, so it drops to `IDLE` before it can write under a record it no longer holds, and it is never mistaken for a record conflict.
- `/proceed s` switches to the holder. In the holder itself it is a noop with a warning; with nothing unfinished it is an error.

### Repair mode

- Repair mode is entered when the plugin cannot explain what it sees: a session in `S2` or `S3` — where an iteration is certain, because `S3` is only reachable with one — while that scope's record is another session's; a record naming `S7`, `S8` or `IDLE`; `archive/PLAN-<id>.md` already exists when a plan would be moved there; or that move or the template write fails. None of it is guessed around.
- A *missing* record is not a bug: a session in `S2` or `S3` re-creates it — on `session_start`, on `/workflow enable` and before every model request — which is what keeps a session working after the file was lost. Re-creating it allocates the next id and moves nothing — a plan on disk belongs to the session that is already working on it. In `S1` and `S4`–`S6` a missing record is not re-created at all, because nothing there proves an iteration: see A lost iteration record file.
- `/workflow repair` is the entry the human controls, and the only one that needs no condition: it is wanted precisely when the plugin does not notice that something is wrong. What it enters is the same mode — the same `S8` permissions, no record written, the same exit; only the reason differs.
- Rather than guess, the plugin enters repair mode **in the session that sees the inconsistency**: that session is locked to `S8` (REPAIR), writing the iteration record is suspended, and every state command is rejected. `S8`'s permissions otherwise apply: the session may edit `workflow/` and run commands. The only ways out are restarting pi (which also clears the mode) or `/workflow disable`, which keeps working as the escape from a broken repair mode. Other sessions are not told and keep running: repair mode is memory-only, and a project-wide lock would have to be a durable marker that could lock everyone out — worse than the risk. The human fixes it and restarts.
- Repair mode is **per session and not per scope**: it is judged on whatever the session holds in either scope, and it leaves both scopes' recorded states untouched, so after the restart the session resumes in the scope that was current and in the state each scope had.
- It exists only in the running pi process. It is cleared by restarting pi, which is also what makes a fix take effect. If the inconsistency survives the restart, the mode returns.
- When it comes back, the record file is the cause and the notice prints its path: delete that file, or use `/workflow disable`, which works from repair mode. Repair mode never deletes the record itself — the record is the evidence of the bug.

### A lost iteration record file

- In `S2`/`S3` the state proves the iteration, so the record is re-created with the next id and nothing on disk moves (see Repair mode).
- In `S1` it does not either: a record there is a paused iteration, and nothing on disk proves it. The iteration is lost the same way and it is told once, when the loss is noticed; its next `/proceed` starts a new iteration, and the plan on disk stays unmarked until that one archives it.
- In `S4`–`S6` it does not: a session with no record there is a quick pass, and nothing distinguishes it from one whose record was lost. So a lost record means that scope's iteration is gone and the session is in no iteration there any more. It continues as a quick pass — `S4` → `S3` is refused from then on, `S7` marks nothing, the plan stays unmarked and the scope's next iteration archives it — and it is told once, when the loss is noticed.
- Losing one scope's record says nothing about the other scope.
- That is the only way an iteration can disappear without a trace, and the reason nothing else may create a record: every other record has an iteration behind it.

### Headless modes

- `print` (`-p`) and `json` cannot show a dialog, so approval, the `S7` selector and the `S6` conflict dialog cannot work there. The workflow is therefore **off** in those modes: no state section, no tools, no iteration record — exactly as if the plugin were not loaded — and one line on stderr says so, once per process. This is session-wide, not per scope.
- `PI_WORKFLOW=1` turns it on for that invocation. That is how a change to the plugin is exercised headless; the gates that need a keypress still cannot be passed there.
- `rpc` has dialogs, so it is not headless: it governs as usual.
- Being off means inert, not skipped: a headless run neither takes nor clears a record, so a session that was left unfinished keeps its iteration exactly as if the run had not happened.

### Turning it off

- `/workflow disable` is the kill switch: the state machine stops governing this session immediately — normal tools are restored and the label is cleared — for both scopes. It does nothing else: the record files, both `PLAN.md` files and the session's states are left exactly as they are, so `/workflow enable` and a restart both return the session to the scope it was in and to the state each scope had — an iteration stays frozen, not freed.
- Resilience comes from two things, neither of which is a safer way of turning the plugin off: abstaining from turning it off, and repair mode catching a state the plugin cannot explain. The plugin never disables itself.
- It affects only the session it is typed in. Other sessions keep their own state. Nothing about disabling is persisted: `/reload` or a restart brings the workflow back, and removing `.pi/settings.json` turns it off for good.
- `/workflow improve` is the opposite escape: it moves the session to the workflow scope from wherever it is, aborting any running turn first and starting none. A session stuck in `S3`, or blocked in `S1`, can always go and work on the plugin.

### What the agent sees

- The `workflow` section of the system prompt is written once per run, but the state can change inside a run — the agent's own `workflow_advance` is one. So the plugin re-asserts the section before **every model request**: it drops the previous re-assertion and appends the current one as a mid-conversation system message. Providers that cannot take one rebuild the prompt from the replayed sections.
- It is idempotent: when the model would already read the current section, nothing is added and the request is untouched.
- The section names the current scope, its root, the artifact paths of the current state, and the other scope with its state and iteration.
- `workflow_state` is a read-only tool, active in every state and in repair mode. It reports the state, the scope, the open iteration's id, purpose, permissions, valid commands and who owns the iteration — both scopes, one line each. When anything looks inconsistent, this — not the badge and not the human — is how the agent finds out what is true. While the workflow is disabled it reports only that, plus the scope and state it would resume in: no permissions, because none apply.

### Handover

- A command never reaches the model, so a state change it makes is invisible to the agent, which was not in that turn. Every command-driven state change therefore writes one line into the transcript: the new state, and what to do — or not to do — there. The line is a custom message, not a user message, and it is displayed, so a notice that is missing can be seen while the workflow itself is being worked on.
- The split is a rule, not a habit: a **user message** is only ever text the human typed and submitted, exactly as they wrote it, with nothing added — no state name, no explanation, no relabelling of what they said. Everything the plugin has to say is a custom message, and displayed, so the agent can always tell what its human instructed from what the machine inferred or nudged. The one user message a command may produce is the editor text the `/proceed` key carries with it (see Commands); no other path in the plugin speaks as the human.
- Where the destination state expects the agent to act now, the line starts a turn with it: `S1` → `S2`, `S2` → `S3`, `S5` → `S4`. Unless the human used the `/proceed` key and it carried text: then the line is written without starting anything and the human's own message starts the turn (see Commands).
- Everywhere else the line is a notice only, and no turn is started: `IDLE` → `S1`, `IDLE` → `S5`, `S6` → `S5`, and `/proceed n` → `S1`. `S5` waits for the human to describe the fix and `S1` waits for the human to talk, so a turn there would be noise.
- **A scope switch starts no turn, whatever state it lands in.** Switching is the human moving to speak, not asking the plugin to work: a turn there would either get in front of the message they came to type, or demand an answer they did not ask for. So a switch writes its line and stops, and the agent's next turn is the human's next message, read with that state's own prompt. The line is the scope one for `S1`–`S4` — *you are in the <scope> scope, still in <state>; the work on disk is unchanged, continue it when the human says to* — the state's ordinary notice for `S5`–`S7`, and nothing for `IDLE`, where the badge and the notification are the only sign of the switch. `S1` is the clearest case: the scope is entered with nothing running, and the first thing the human says is the go, exactly as from `IDLE`.
- No notice for a change **into** `IDLE`: it is the one state where any message moves the machine, so the line would first be read in `S1`, where it no longer applies. Silent for that reason: the `S7` selector going to `IDLE`, and a scope switch into `IDLE`.
- Agent-owned moves do not notify: `S3` → `S4`, `S4` → `S6` and the two backward edges `S3` → `S1` and `S4` → `S3` already happen inside a turn, and the agent knows where it is.
- A state-changing command is refused while a turn is running (see Busy turn). `/proceed n`, `/workflow improve` and `/workflow project` are the ones that act mid-turn, because they abort the run first; the notice is therefore always sent from an idle session.

### Running commands

- Shell access is free only in `S4` and `S8`.
- Everywhere else the agent has `bash_approved(command, purpose, why_safe)`: it must name the exact command, say what it does, and say why it cannot modify anything out of scope. The human approves or denies with one keypress.
- An approved command runs through the local shell backend directly, not through the `bash` tool: that tool is inactive exactly in the states that need this one, and a nested call would be blocked by the plugin's own `tool_call` handler. Its exit code becomes the tool result's error flag, and its output is truncated like any other tool output.
- Every call is asked — an approved command does not approve the next one. Denial comes back as an ordinary tool result, so the agent carries on without the command instead of failing the turn.
- Searching is not a command: where the shell is gated, `grep`, `find` and `ls` answer it without an approval; where the shell is free, the shell answers it and the trio is not switched on beside it.
- **Asking is a last resort, not a habit.** The agent never calls `bash_approved` for information that `read`, `grep`, `find` or `ls` can produce. That is a hard rule, not a preference. The tool exists for what is not on disk: an `npm` invocation, a `curl` request, the state of running processes.
- **The approval ends the work, it does not start it.** Everything that does not depend on the command's output is done first, so that approving it produces an answer a few seconds later instead of starting the real work. Afterwards the agent may carry on in the same turn: the human is at the keyboard once the key is pressed.
- **A command that serves a later state waits for it.** If the work the command serves belongs to a state further along, the agent does not ask for it now: it may name the command, say what it would be for, and stops IFF that would be relevant in the current state. It may also persist planned bash commands in the plan (S3) including which decisions their outcome would shape.
- These three rules are carried by the shell line of every gated state's prompt: one statement, present in every state that has the tool, never a per-state copy. The tool description repeats the first two, because it is read at the moment the agent decides to call.
- Nothing enforces them: the plugin still runs whatever the human approves, and an out-of-scope command can still be approved. They are conventions, like the rest of a state prompt (see Enforcement).
- A read-only tool the human configured stays theirs: it is not taken away where the shell is free, and `/workflow disable` restores exactly the set the human had. Only the tools this plugin invents — `bash_approved`, `workflow_advance`, `workflow_state` — prove that a set was already governed; an active `grep`, `find` or `ls` proves nothing, because the human may have put it there.

## Pi UX

The state is a badge on the **editor's bottom border**: right-aligned, flush with the terminal edge, just below the input. Every state carries one disambiguating word next to the number — `IDLE`, `S1 (ALIGN)`, `S2 (SPEC)`, `S3 (PLAN)`, `S4 (IMPLEMENT)`, `S5 (QUICK)`, `S6 (TEST)`, `S7 (NOTES)`, `S8 (REPAIR)` — and the workflow scope adds its own: `S3 (PLAN · WORKFLOW)`, and `IDLE (WORKFLOW)` right after `/workflow improve`. `S8 (REPAIR)` is never scope-marked, because repair is session-wide. Bold and colour-coded: accent in `S1`–`S3` and `S5`, success in `S4`, warning at `S6`, error in repair, when blocked by another session, and for `S8`. Being blocked is colour only, with no marker character. It costs no extra line.

A session that holds no iteration record **in the current scope** is in a **quick pass**, and in the three states where one can be live (`S4`–`S6`) the badge says so: `S4 (IMPLEMENT · NO ITERATION)`, or `S4 (IMPLEMENT · WORKFLOW · NO ITERATION)` in the workflow scope. The marker is text rather than another colour, because what it announces is an absence — no plan, no approved spec, `S4` → `S3` refused — and that is worth reading in words; the colour stays the state's own. Outside `S4`–`S6` having no iteration is normal, so those states stay unmarked. The project scope is unmarked because it is the default; the workflow scope is marked in words so you can see at a glance which tree you are about to edit.

The most common command has a key: `⌘P` (`super+p`), with `⌃⌥P` (`ctrl+alt+p`) registered beside it as the fallback. Both are `P` for proceed and neither is taken: pi already uses `ctrl+shift+p` for model cycling, kitty's own shortcuts live in `ctrl+shift` and not `ctrl+alt`, and macOS binds neither. `super` only reaches the program if the terminal reports the modifier separately and pi asks for it — kitty can, but that is a claim to check by hand rather than to assume — which is why the fallback exists. The pair is literal and belongs to the plugin, not to `keybindings.json`, so rebinding is a code change; `/hotkeys` lists both, and one that turns out not to be delivered is removed rather than left dead.

Why not the footer: `setStatus()` always renders on a third footer line, and `setFooter()` would replace a footer that other plugins also write to. The editor's bottom border (`renderBottomBorder`, via `setEditorComponent`) is an existing line directly under the input that belongs to this plugin alone.

If another extension installs its own editor, the last factory wins and the badge disappears; `/workflow disable` removes only our own editor, never someone else's.

## Running the plugin

The plugin is always loaded in this repository: `.pi/settings.json` lists `../workflow`, which resolves through `workflow/package.json`. pi asks for project trust the first time; after that every interactive session started in the project folder is governed by the state machine, in both scopes.

- **Code changes** need `/reload` (or a restart) to take effect; the badge appears on the editor's bottom border once the workflow is enabled. A reload resumes the state from the session record and the iteration records, so it costs a turn, not an iteration.
- **The iteration record files** are `<agent-dir>/workflow/<project-slug>.<scope>.json`. Deleting one clears ownership in that scope without touching any session and forgets the iteration id; the next iteration there allocates a new one that does not collide with any plan on disk or in the scope's `archive/`. In `S2`/`S3` the session re-creates it; in `S4`–`S6` the iteration is lost and the session goes on as a quick pass (see A lost iteration record file). Its path is printed in the repair notice, which is the moment you need it.
- **Request trace**: every model request appends one line to `<agent-dir>/workflow/<project-slug>.requests.jsonl` — state, scope, prompt-section hash, the tools the plugin asked for, and whether it patched the request. It never reaches the model and the plugin never reads it back; it exists so a lost provider cache can be attributed afterwards. Delete the file whenever you like, and `node workflow/tools/cache-report.mjs <session-dir>` prints the cache losses it can see.
- **Repair mode** is memory-only: restart pi to clear it.
- **One host warning is muted**: pi scans ancestor directories for `AGENTS.md`, and macOS denies access to `/Users/heartlabs/dev/prompt-yourself/AGENTS.md`, so pi logs `Warning: Could not read …` with `console.error` while the TUI is live — which wipes the footer. `src/quiet.ts` drops exactly that message for files outside this project, and nothing else. Granting the terminal access to the parent folder (or removing its `AGENTS.md`) would make the hack unnecessary.
- **Kill switch**: `/workflow disable` stops governing this session and writes nothing, so `/workflow enable` or a restart resumes it exactly where it was, in both scopes; `/workflow improve` always takes you to the workflow scope.
- **Headless** (`-p`, `--mode json`) is off unless `PI_WORKFLOW=1` is set for that invocation; it says so on stderr. See Headless modes.
- **Gaps**: [`TODO.md`](../TODO.md) lists what the spec describes (or should describe) that the code does not do yet.
- **Tests**: `cd workflow && npm run check` (typecheck + the tests covering the transition table, permissions, handover, iteration records, artifacts, scopes and the handlers).

### Manual checks

Some behaviour can only be verified by hand, in a TUI. Run these after touching the badge, the dialogs, the iteration records, the scope machinery, the tools or the shortcut:

1. Badge: right-aligned on the editor's bottom border, coloured per state, gone after `/workflow disable` and the default editor is back.
2. `S7`: the two options land in the workflow scope and in `IDLE`, neither starting a turn; dismissing and then typing keeps the session in `S7` and reopens the selector; `/proceed` reopens it too.
3. Bash approval: shows command, purpose and `why_safe`; approving runs it and its output reaches the agent; denying is an ordinary tool result, not a failed turn.
4. Discovery: in `S1` the agent calls `ls`/`grep`/`find` without any dialog, and in `S4` it uses the shell for the same; a `grep` the human configured is still there after `/workflow disable`, and one the plugin merely lent is gone.
5. Two sessions: the second is blocked in `S1` with a red badge and the warning; `/proceed` names the holder and the scope; `/proceed s` switches and the switched-to session focuses the iteration's scope; a holder in `S6` offers the switch/close dialog.
6. Kill a session in `S3` and reopen it: it resumes in `S3` and re-writes the record.
7. Repair: with the session in `S2`/`S3`, hand-edit that scope's record file so it names another session's id — this session shows `S8 (REPAIR)`, the notice names the file, restarting clears it. The session whose id was written adopts the state instead, because the record is authoritative.
8. Iteration id: `/workflow`, the startup notice and the `# Plan — iteration <id>` header agree; `/proceed n` writes `> aborted`; the next `/proceed` into `S2` leaves the template behind and puts the plan in the scope's `archive/PLAN-<id>.md`. The workflow scope numbers on its own.
9. Disabled holder: `/workflow disable` in a session that holds an iteration, then `/workflow enable` — it comes back in the iteration it was in, not in `IDLE`, and `/workflow` names the same id. The same after a restart.
10. Disabled quick pass: `/proceed q` from `IDLE`, `/workflow disable`, `/workflow enable` — it comes back in `S5` with no record (`/workflow` says `free`), not in `IDLE`.
11. Parallel work: with one session holding an iteration in `S2`, a second session runs `/proceed q` and walks `S5` → `S4` → `S6` without a warning; `workflow_state` reports no iteration for it, and the badge carries `· NO ITERATION` in all three states. A third session is still blocked in `S1` by the first.
12. Scopes: `/workflow improve` from a project `IDLE` lands in `IDLE (WORKFLOW)` without starting anything, and the next message starts `S1`; a switch into a paused `S2`–`S4` writes the scope line and starts no turn, and the next message continues it; `/workflow project` returns without starting anything, `IDLE` included; the badge carries `· WORKFLOW`; `S4` in the project scope refuses to edit `workflow/` and `S4` in the workflow scope refuses to edit `src/`; both scopes' states survive a restart.
13. Two iterations: hold an iteration in each scope, `/proceed n` in one, and the other's plan, record and id are untouched.
14. Chat and notices: a message in `S2`, `S3` or `S4` leaves the badge where it is and aborts no turn; `/proceed q` from `IDLE` and from `S6` writes one visible notice line and starts no turn; `/proceed n` in `S3` writes the abort notice; a change into `IDLE` writes nothing.
15. Forced repair: `/workflow repair` from `S6`, from `IDLE` and from the project scope lands in `S8 (REPAIR)` with the notice; `edit` and `write` work there even when the session's baseline is unknown, an edit outside `workflow/` is refused, `/proceed` is rejected, `/workflow` still reports both scopes, and a restart returns the session to the state it had before the command.
16. The key: in `S1`, type a sentence and press `⌘P`; in a fresh `S1`, the same with `⌃⌥P`. Whichever arrives moves the session to `S2`, and the sentence appears in the transcript as the human's own message — not folded into the workflow's line — and is the last thing in the agent's first request there, after the handover line; that is the moment to note which of the two keys works on this machine and delete the other. Text beginning with `/` arrives as plain text, not as a command. Pressed in `S3` (no forward step) it writes the error and leaves the text in the editor; in `S6` it lands in `S7` and the text is still there; pressed while the agent is mid-turn it refuses and sends nothing. With an empty editor it is plain `/proceed`.

## Commands

We need a way for the human to unambiguously advance states: `/proceed`, `/proceed q` for a quick pass, `/proceed n` to abandon the current pass and `/proceed s` to switch to the session owning the iteration. `/workflow` reports both scopes, `/workflow improve` and `/workflow project` switch between them, `/workflow repair` forces repair mode from any state, and `/workflow enable|disable` switches the plugin off and on. Commands that do not apply in the current state are answered with an error, never ignored. Chat is the default input and changes nothing about the state, with one exception: in `IDLE` any message starts an iteration. `S7` uses a selector instead of a command; a message there is swallowed and reopens it.

Three dialogs, each decided with a single keypress: the `S7` selector, the `S6` conflict dialog (*switch* / *close and continue*), and the bash approval showing command, purpose and reason.

Typing `/proceed` is not the only way to send it: the key in Pi UX runs the same bare command — same guards, same errors, same notices, no argument, so `q`, `n` and `s` still have to be typed — in both scopes alike.

The key carries the editor with it, and the state moves first, under exactly the rules of the row it is in, the mid-turn refusal included. Only when it actually moved is the text, if there is any, sent in the state it landed in: as the human's own message, the last thing in the request that starts the transition's turn. So the answer typed in `S1` is the first thing `S2` reads, and the state being left never sees it. Where the transition has a line of its own to hand the agent, that line is written without starting anything and the human's message is what starts the turn — the agent reads the two together, the machine's line first and the human's words last. When the state does not move — an error, the refusal mid-turn, `S7`'s selector — or it lands where chat is swallowed (`S6` → `S7`), the text stays in the editor untouched. An empty or whitespace-only editor makes the key indistinguishable from `/proceed`.
