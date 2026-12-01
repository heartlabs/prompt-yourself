# Workflow

The pi plugin in this folder implements the workflow an agent follows while working in this
repository. The workflow is a state machine that always tells the agent where the agent is and
what the agent can touch there. The machine enables or disables the tools of each state
accordingly.

The workflow exists for two problems:

1. **The human's discipline.** It is easy to give in to "vibe coding" for the quick dopamine hit and
   lose track of what is being built. The gates force a regular reflection on how it is going and
   on what the intent still is.
2. **The agent's bounds.** The agent MUST NOT code away while the human and the agent are still
   planning: the tools are gone. The agent SHOULD NOT build what nobody asked for, and the agent
   asks before widening the scope.

The machine runs in one of two scopes, `project` or `workflow`. The scope model — roots, what each
one owns, switching, the boundary, per-scope storage — is
[`workflow-scopes.md`](./workflow-scopes.md). This file is the machine that runs in either.

## Artifacts

Every file a scope owns, and where it lives: [`artifacts.md`](./artifacts.md).

## States

Every load-bearing word is defined in [`glossary.md`](./glossary.md). Conventions used below:

- **Owner** — *Human*: the agent waits and only answers when asked. *Agent*: the agent acts and
  moves the machine itself. *Both*: free conversation, the human moves the machine.
- **Gates** (`G0`–`G8`) are decision points, not states. Each gate is documented as the exit of the
  state before it, with who MAY pass it.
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
- **Transitions** — slash commands and `workflow_advance` move the machine; in `IDLE` any other
  message does. Each slash command is defined once under [Slash commands](./commands.md). A
  state's Transitions say only what it does here, where it leads, or that it is refused. A slash
  command that does not apply is rejected with an error to the human, never silently ignored, and
  an error never changes the state. An interrupt changes nothing either: state, record and
  artifacts stay, and the next message is a message like any other. A slash command never reaches
  the model, so the plugin writes a line into the transcript. That line is how the agent learns
  that the slash command ran (see [Handover](./commands.md)).
- **Busy turn** — the plugin refuses a state-changing slash command while a turn is running. The
  old state built the prompt in flight. The human waits or presses Esc. `/proceed n`, `/workflow
  improve` and `/workflow project` are the exceptions: each aborts the run first. A message is not
  a slash command and aborts nothing.

### IDLE

**Purpose** — Park the agent between iterations; the human decides between a full iteration and a
short circuit.

**Owner** — Human.

**May** — wait; answer questions and read the repo if asked.

**Must not** — modify any file, or begin work without being told which way to go.

**Entered from** — `S7` without going to the other scope, or a switch into an idle scope:
`/workflow project`, and `/workflow improve` too. A switch into `IDLE` leaves the scope `IDLE`.
Arriving through a switch is a return in both directions. The return writes nothing and starts
nothing. In the workflow scope the badge reads `IDLE (WORKFLOW)`.

**Exit** — `G0` (human): full iteration → `S1`, small change → `S5`.

**Transitions** — `/proceed` → `S1`. `/proceed q` → `S5`. Any other message → `S1`. While idle,
opening a conversation and starting the next round are the same thing: the first thing the human
says is the go. `/proceed n` → error, nothing to abandon. `/proceed s` → the holder, or an error if
nothing is unfinished. `workflow_advance` → not available. No input → stays.

### S1 ALIGNING

**Purpose** — Reach a shared understanding of the intent before anything is written. This prevents
specifying or building a solution to a misunderstood problem.

**Owner** — Both.

**May** — ask questions, read the repo, propose options, state its own uncertainty, report status.

**Must not** — modify any file, including a spec. The agent SHOULD NOT sketch an implementation or
start on the obvious parts.

**Entered from** — `G0`, `G1` (still unclear), `G2` (human disagrees), `G4` (plan spotted
something unclear), `G6` (a quick pass was not enough). Also a switch back into a paused `S1`,
which resumes the scope and waits for the human's first message exactly as `G0` does (see
[Handover](./commands.md)).

**Guidelines** — ask, do not guess. Restate the intent and name the assumptions behind the
restatement. Keep asking until the requirement is unambiguous, then say so.

**Exit** — `G1` (agent): still unclear → stay and ask more, all clear → `G2`. `G2` (human):
disagrees or corrects → stay, agrees → `S2`.

**Transitions** — `/proceed` → `S2` (`G2`). The slash command errors while another session owns
this scope's iteration. The slash command opens the switch/close dialog when the holder is in `S6`
(see A blocked session). `/proceed n` → abort the iteration this session holds here (plan
`aborted`, record cleared) and stay in `S1`. With no open iteration the slash command is an error.
`/proceed q` → `S5`. Any other message
→ stays, since corrections and new doubts are the normal content of `S1`. `workflow_advance` → not
available, `G1` is a report. No input → stays.

*Why:* The edge is on trial. A quick pass was reachable only after an iteration had started or
ended, so the choice between one and an iteration is now made before the plan is written rather
than after.

### S2 SPEC DRAFTING

**Purpose** — The spec holds the human's expectations and requirements and is the source of truth
for them. The spec is the only part of this prototype that survives the throw-away code. Working
on the spec is working on the problem: an agreed spec change is the signal that the technical
details can be decided.

**Owner** — Agent.

**May** — modify any `.md` file directly under the current scope's `specs/`; creating one is fine,
deleting is not. Read anything.

**Must not** — touch any other file. The agent SHOULD NOT put code, a plan or an implementation
detail in the spec.

**Entered from** — `G2` (human agreed it is clear).

**Guidelines** — write only what was agreed in `S1`; no new scope, no solution design, no hedging.
Ask rather than invent a decision.

**Exit** — `G3` (human): approved or edited by hand → `S3`. Rework is not an exit: a spec that still
needs changes is changed here.

**Transitions** — `/proceed` → `S3` (`G3`); a hand edit is part of approving the spec, and the slash
command is still needed. `/proceed n` → `S1`; the plan, which only a rework round trip can have
left behind, is marked `aborted`. The spec edits stay, with a notice asking the human to note
what is unimplemented. `/proceed q` → error, no short circuit out of a spec review. Any other
message → stays, deliberately undifferentiated. A question about the wording and a request to
change it are answered the same way, by an edit in place. `workflow_advance` → not available, no
agent edge leaves `S2`. No input → stays.

### S3 PLANNING

**Purpose** — Turn the approved spec into unambiguous technical steps. The plan bounds `S4` and
makes the work auditable afterwards.

**Owner** — Agent.

**May** — modify the current scope's `PLAN.md` only, which is the template with `# Plan — iteration
<id>` above it, written when the iteration started. Read anything.

**Must not** — modify code or the spec.

**Entered from** — `G3` (spec approved), `G5` (could not follow the plan). The `G5` edge needs an
iteration of the session's own, so it never happens in a pass started at `G0`.

**Guidelines** — plan one iteration only, with steps that are concrete and verifiable. Verify the
plan is unambiguous before leaving `S3`. Do not plan beyond the spec. A plan that needs more than
the spec allows has found a spec gap. Say so and take the work back with `workflow_advance({
state: "S1" })`. The plan MAY name the shell commands the work needs, and what each outcome would
implicate, so `S4` can act without stopping to ask. A shell command deferred from an earlier state
is named the same way.

**Exit** — `G4` (agent, and agent only: the gate slows the agent down and makes the agent think,
it is not a permission). Something unclear or out of spec → `S1`, handing the human the stuck
plan. A plan that is unambiguous → `S4`, where the agent implements the plan.

**Transitions** — `workflow_advance({ state: "S4" })` → `S4` (`G4`). `workflow_advance({ state:
"S1" })` → `S1`. The plan stays on disk, and the iteration stays open, paused and held. No turn
starts, because the agent is already in one. The edge says the plan cannot be finished, not that
it is finished. Any other target → error, only `S1` and `S4` are exits. `/proceed` and `/proceed
q` → error, the human has no gate here. `/proceed n` → `S1`; the unfinished plan is archived at
the next iteration. Any other message → stays. Whether a message means the plan has to change is
the agent's judgement. If the plan cannot be finished as specified, the agent takes the plan back
with `workflow_advance({ state: "S1" })`. No `workflow_advance` → stays: not finishing the plan is
not a transition.

### S4 IMPLEMENTING

**Purpose** — Do the planned work and prove it passes the agent tests, without expanding scope.

**Owner** — Agent.

**May** — edit any file under the current scope's root, run shell commands and tests.

**Must not** — the agent SHOULD NOT change the spec, add what the plan does not contain, skip
verification or start cleanup nobody asked for.

**Entered from** — `G4` (plan approved), `G6` (quick pass allowed).

**Guidelines** — follow the plan. If the agent cannot follow the plan, the agent stops and says so
instead of improvising, and goes back with `workflow_advance({ state: "S3" })`. The plan is what
needs fixing. When done, report what changed, how it was verified, and what was not run. In the
workflow scope the agent edits the plugin that governs the session. Run the tests before leaving
`S4`, and expect `/reload` to resume the state rather than end it.

**Exit** — `G5` (agent): cannot follow the plan → `S3`; work complete and agent tests pass → `S6`.
The `S3` edge needs an iteration of the session's own.

**Transitions** — `workflow_advance({ state: "S6" })` → `S6` (`G5`).
`workflow_advance({ state: "S3" })` → `S3` with the same record and in the same turn. The iteration
stays open and the plan is revised rather than abandoned. Without an iteration the edge is an
error, because there is no plan to revise and no approved spec. Any other target → error.
`/proceed` and `/proceed q` → error. `/proceed n` → `S1`, dropping the unfinished work; without an
iteration it marks and clears nothing. Any other message → stays; whether it means the plan has to
change is your judgement. No `workflow_advance` → stays: working, testing and fixing are inside
this state.

### S5 QUICK PASS

**Purpose** — A short circuit for small fixes that do not change the spec: no ceremony for a typo
or a cosmetic bug. The human still decides what is small.

**Owner** — Both; only the human decides that a short circuit is allowed.

**May** — chat, read the repo. A quick pass starts no iteration, so it blocks nobody and is blocked
by nobody. `S5` → `S4` → `S6` can run beside another session's iteration, and an iteration can start
beside a quick pass.

**Must not** — modify any file. A quick pass produces no artifact: no spec, no plan.

**Entered from** — `G0` (small change), `S1` (the short circuit taken before a plan
exists) or `G7` (bug or cosmetic issue). None of them changes anything about ownership: the
pass keeps the record it arrived with, or arrives without one. **With a record** — a small fix
inside the scope's still-open iteration. The record, id and plan are kept (`G7`, and `S1` while
the iteration is open).
**Without one** — no record, no id, no plan. The cases are `G0`, `S1` before an iteration is
opened, and `G7` coming back from `S6` inside a quick pass.

**Guidelines** — keep it a conversation. Confirm the change is small and agreed before
implementation starts. If the change needs a spec or plan change, say so and hand the decision back
to the human.

**Exit** — `G6` (human): proceed → `S4` with the agreed change standing in for the plan; needs a
full iteration → `S1`.

**Transitions** — `/proceed` → `S4` (`G6`), nothing written on the way. `/proceed n` → `S1`
(`G6`: needs a full iteration). With a record the iteration ends here; without one the pass is
dropped. `/proceed q` → error, the session is already in a quick pass. Any other message → stays,
because the fix is described here, so chat cannot be the signal to leave. `workflow_advance` → not
available. No input → stays.

### S6 MANUAL TEST

**Purpose** — Make the human look at the result instead of trusting the agent's tests. This catches
the case where everything passes and the behaviour is still wrong.

**Owner** — Human.

**May** — answer questions, explain the change, point at where to look, read code if asked.

**Must not** — modify files. The agent SHOULD NOT fix things proactively, start new work or argue
with the verdict.

**Entered from** — `G5` (implementation complete).

**Guidelines** — wait. Be reachable and precise when asked, and do nothing until the human decides.

**Exit** — `G7` (human): bug or cosmetic issue → `S5`; works as intended or a bigger change is
wanted → `S7`.

**Transitions** — `/proceed` → `S7` (`G7`: it works or a bigger change is wanted). `/proceed q` →
`S5` (`G7`: bug or cosmetic issue), nothing written. The record, if there is one, comes along and
the iteration stays open. The pass can still go back to planning with `S4` → `S3`. A quick pass
that reached `S6` stays a quick pass, and that edge stays refused. `/proceed n` → `S1`, freeing the
record for whoever waits on it, or dropping a quick pass. Any other message → stays, because chat
stays available so the human can ask how to test what was built. `workflow_advance` → not available.
No input → stays.

### S7 FEEDBACK NOTES

**Purpose** — Have the human reflect on the iteration — on what was built and on how the workflow
felt — before moving on. The notes are the human's own; nothing is managed or read by pi.

**Owner** — Human. No chat: the state is a dialog, not a conversation.

**May** — be asked nothing; the agent does not act.

**Must not** — modify files. The agent SHOULD NOT treat this as a chance to sneak in fixes.

**Entered from** — `G7` (it works, or a bigger change is wanted). The iteration, if there is one,
ends here, and one that wrote a plan gets `> completed <date>` under its heading. The file stays
until the next iteration starts.

**Guidelines** — stay out of the way; this is a reminder to the human, not a task for the agent.

**Exit** — `G8` (human): work on the workflow → the workflow scope; nothing to improve → `IDLE` of
this scope.

**Transitions** — entering prints the reminder and opens a selector with *Work on the workflow* and
*Back to idle*. *Work on the workflow* is the `/workflow improve` switch. Inside the workflow scope itself the
choice is a noop with a warning. The selector closes, the session stays in `S7`, and the next input
reopens it. *Back to idle* leads to this scope's `IDLE`. The selector
owns the input while it is open, so chat is unavailable rather than discouraged. There is no
free-text way out, and `/proceed` does not advance the state. Dismissing the selector without
choosing keeps the session in `S7`. The next typed input is swallowed and reopens the selector, and
`/proceed` reopens it too. `/proceed q`, `/proceed n` and `workflow_advance` → error.

### S8 REPAIR

**Purpose** — Fix the plugin when the plugin cannot explain what it sees. Not a place to work: the
failsafe.

**Owner** — Both. A free session: chat and edits alternate freely.

**May** — modify anything inside `workflow/`, run any shell command. Those tools are always there,
whatever the session's baseline says. Repair mode lends `edit`, `write` and the free shell for as
long as it lasts, and records nothing. Repair mode can never hand a session a tool that the
session did not already have.

**Must not** — touch the project outside `workflow/`. Nothing here follows the normal workflow.

**Entered from** — repair mode only (see [Repair mode](./operations.md)), or `/workflow repair`
from any state with no condition required. A session that resumes with `S8` recorded is put back
into repair mode. No state, `workflow_advance` or iteration leads here.

**Iteration record** — none: repair mode writes no record and changes no scope's (see
[Repair mode](./operations.md)).

**Guidelines** — find the bug, fix the bug, and say what the agent changed. The human restarts pi
for the fix to take effect.

**Exit** — none. Restarting pi clears repair mode, and `/workflow disable` is the escape while the
plugin is broken.

**Transitions** — the plugin rejects every state-changing slash command and `workflow_advance`
(see [Slash commands](./commands.md)). `/workflow repair` → stays, with a notice saying so.
`/workflow disable` still works and is the way out of a broken repair mode. Any other message →
stays. Nothing else leaves the state.

## Coordination

The plugin is loaded for this project only, so every session in the project shares one workflow,
made of two scopes. **Assumption:** every session is started in the project folder; a session
started elsewhere is out of scope of this spec.

### One iteration at a time, per scope

- Each scope has at most one open iteration, with exactly one record naming id, session, state and
  start.
- **One record, one iteration**: a session holds a record exactly while it holds an open iteration
  in that scope. The record always names that iteration and the id of the iteration. Only a
  session that started the iteration has one. A quick pass never does, and a rework round trip
  (`S3` → `S1` → `S2`) keeps the record it has.
- **Starting** an iteration allocates the next id of that scope and archives the previous
  iteration's plan in the same step. This happens when a session enters `S2` without already
  holding an iteration, and nowhere else.
- **Kept** across every move inside `S1`–`S6` and across scope switches. A trip back to `S1` pauses
  the iteration rather than ending it, and killing the terminal in `S3` and resuming later
  continues in `S3`.
- **Cleared** only when the iteration ends (`S7`, `/proceed n`) or another session closes it
  backstage. Exit, crash, kill, `/workflow disable`, a scope switch and a headless run never clear
  it. Inertness never touches the file, so a dormant iteration is frozen, not freed.
- **The record wins over the session's own memory.** Where the record is this session's, the state
  the record holds is the truth for that scope. Where it is not, the session's remembered state is
  (see [Repair mode](./operations.md) for the cases where that is a bug).
- There is no heartbeat and no unlock slash command: the file is the only state. **Assumption:** a
  second pi process on the same folder shares the files and needs no further protocol.
- Nothing protects two sessions from editing the same file, in one scope or across the boundary.
  The record protects the iteration's artifacts, not the working tree: the spec in flight,
  `PLAN.md`, the archive and the human's hand-test of a planned change.

### A blocked session

- A session that wants to start an iteration while another session owns the one in that scope
  stays in `S1` of that scope. The plugin warns human and agent, and chat and normal `S1` work
  stay available. `/proceed` is answered with an error naming the holder, the state of the holder
  and the id. The blocked session has no id of its own and is not part of that iteration. `S1` is
  the only state a session can be blocked in, and blocking is per scope. The session can still
  work in the other scope.
- When the holder is in `S6`, `/proceed` opens a dialog instead: *Switch to it* or *Close it and
  continue*. One keypress each, and dismissing the dialog changes nothing.
- *Close it* clears that scope's record, which ends that session's iteration there; the plan is
  archived unmarked at that scope's next start. The mark closes that session for that scope and
  lets the blocked session finish its move into `S2`. Reopened, that session's closed scope lands
  in `IDLE` with a warning that the workflow was closed elsewhere. The old state and artifacts of
  the scope stay unused, and the other scope of the session keeps running. A turn already in
  flight gets there too: the plugin reads the mark before its next tool call or model request. The
  session drops to `IDLE` before it can write under a record it no longer holds.

### What the agent sees

- The `workflow` section of the system prompt is written once per run, but the state can change
  inside a run. The agent's own `workflow_advance` is one way. The plugin therefore re-asserts the
  state before every model request. The plugin drops the previous re-assertion and appends the
  current one as a mid-conversation system message. Providers that cannot take one rebuild the
  prompt from the replayed sections. The re-assertion is idempotent: when the model would already
  read the current section, the request is untouched.
- The section names the current scope, its root, the artifact paths of the current state, and the
  other scope with its state and iteration.
- `workflow_state` is a read-only tool, active in every state and in repair mode. It reports state,
  scope, the open iteration's id, purpose, permissions, valid slash commands and who owns the
  iteration, one line per scope. The `/workflow` slash command prints the same report. When anything
  looks inconsistent, this is how the agent finds out what is true, not the badge and not the human.
  While disabled the tool reports only that, the scope and the state it would resume in.

### Running shell commands

- The shell is free only in `S4` and `S8`. Everywhere else the agent has
  `bash_approved(command, purpose, why_safe)`. The agent names the exact shell command, says what it
  does, and says why it cannot modify anything out of scope. The human approves or denies with one
  keypress.
- An approved shell command runs through the local shell backend directly, not through the `bash`
  tool. That tool is inactive exactly where this one is needed. A nested call would be blocked by
  the plugin's own `tool_call` handler. The shell command's exit code becomes the tool result's
  error flag, and its output is truncated like any other.
- The plugin asks on every call. A denial is an ordinary tool result, so the agent carries on
  without the shell command. Searching is not a shell command. `grep`, `find` and `ls` answer a
  search where the shell is gated, and a free shell answers the search. The plugin does not switch
  the trio on beside a free shell.
- **Asking is a last resort.** The agent SHOULD NOT call `bash_approved` for what `read`, `grep`,
  `find` or `ls` can produce. The tool exists for what is not on disk: an `npm` run, a `curl`
  request, the state of running processes.
- **Approval ends the work rather than starting it.** The agent does everything that does not
  depend on the output first. Approving then produces an answer instead of starting the real work.
  Afterwards the agent carries on in the same turn.
- **A shell command that serves a later state waits for that state.** The agent names the shell
  command, says what the shell command would serve, and stops. The agent MAY record planned shell
  commands in the plan, with the decisions their outcome would shape (see `S3`).
- The shell line of every gated state's prompt carries these rules as one statement, never a
  per-state copy. The tool description repeats the first two. Nothing enforces them (see
  Enforcement).
- A read-only tool the human configured stays the human's. The plugin does not take the tool away
  where the shell is free. `/workflow disable` restores exactly the set the human configured. Only
  the plugin's own tools — `bash_approved`, `workflow_advance`, `workflow_state` — prove that a
  set was already governed; an active `grep`, `find` or `ls` proves nothing.

### Recovery and switches

Repair mode, a lost iteration record, headless modes, turning the plugin off and on, running the
plugin and the manual checks: [`operations.md`](./operations.md).

## Pi UX

The state is a badge on the editor's bottom border: right-aligned, flush with the terminal edge,
just below the input. Every state carries one disambiguating word next to the number. The words:
`IDLE`, `S1 (ALIGN)`, `S2 (SPEC)`, `S3 (PLAN)`, `S4 (IMPLEMENT)`, `S5 (QUICK)`, `S6 (TEST)`, `S7
(NOTES)`, `S8 (REPAIR)`. The word is bold and colour-coded: accent in `S1`–`S3` and `S5`, success
in `S4`, warning at `S6`. Repair mode and a block by another session are errors. Being blocked is
colour only, with no marker character. The badge costs no extra line.

In the three states where an iteration can be live (`S4`–`S6`), a session with no iteration record
**in the current scope** is in a quick pass, and the badge says so: `S4 (IMPLEMENT · NO
ITERATION)`. The badge announces the absence in text rather than in another colour. No plan, no
approved spec, `S4` → `S3` refused. Outside `S4`–`S6` having no iteration is normal and unmarked.
Scope markers are in the scopes file.

The badge sits on the editor's bottom border rather than in the footer. `setStatus()` always renders
on a third footer line, and `setFooter()` would replace a footer other plugins also write to. If
another extension installs its own editor, the last factory wins and the badge disappears;
`/workflow disable` removes only the plugin's own editor.

## Slash commands

The slash commands, the dialogs, the key and the handover line: [`commands.md`](./commands.md).
