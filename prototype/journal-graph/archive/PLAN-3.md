# Plan — iteration 3

> completed 2026-11-28

Technical plan for the work of this iteration. The spec is in `specs/`; where this
plan and a spec disagree, the spec wins and we stop.

- One iteration only. Every step concrete and verifiable.
- Do not plan past the spec. A gap is a spec problem: take the work back with
  `workflow_advance({ state: "S1" })`.
- This file is replaced when the next iteration starts. The finished plan is moved
  to `archive/PLAN-<id>.md`.

**Spec:** `specs/workflow-scopes.md`.

**What this iteration is.** Slices A and B only: the mechanism and its tests. The
plugin's own spec (`workflow/README.md`) is **not** rewritten here — it moves to
`workflow/specs/workflow.md` and is rewritten by the **first workflow-scope
iteration**, which is the next iteration and not part of this plan. That handoff is
deliberate and is the demonstration; `workflow/TODO.md` gains one line saying so.

**Ordering fact that must not be mistaken for a breach.** This iteration edits
`workflow/` from the project scope in `S4`. The rule "the project scope may not edit
`workflow/`" is *introduced by this iteration* and is enforced only from the load
that follows it. There is no earlier load in which it could hold.

---

## Steps

### 1. `workflow/src/scope.ts` — new, pure

No pi imports, no disk access; table only.

- `export type Scope = "project" | "workflow"`, `SCOPES`, `isScope`, and
  `DEFAULT_SCOPE = "project"`.
- `rootOf(cwd, scope)`: `cwd` for `project`, `join(cwd, "workflow")` for `workflow`.
- `specsDirOf`, `planFileOf`, `archiveDirOf`: `<root>/specs`, `<root>/PLAN.md`,
  `<root>/archive`.
- `templateFileOf(cwd)`: `<cwd>/workflow/templates/PLAN.md` — unscoped by design.
- `within(root, abs)`: true when `abs === root` or `abs` starts with `root + "/"`.
- `editableInScope(cwd, scope, abs)`: `within(rootOf(cwd, scope), abs)` **and**, for
  `project`, not `within(rootOf(cwd, "workflow"), abs)`.

### 2. `workflow/src/machine.ts`

- `label(state, opts)` gains `scope: Scope`; parts are joined with ` · ` in the order
  word, `WORKFLOW` (only for the workflow scope), `NO ITERATION` (only where
  `quickPass` is allowed and set). `repair` stays first: `S8 (REPAIR)`, never marked.
- `STATE_TABLE.S8`: `word: "REPAIR"`, `color: "error"`, **no `proceed`**, `abort:
  false`, `advance` absent, policy unchanged (`edit: "workflow"`, `shell: "free"`),
  `chat: "chat"`, and `iteration: "none"` — it can hold no iteration any more,
  because repair mode leaves the recorded state untouched and a record can therefore
  never name `S8`. A record that does name `S8` is now a state the plugin cannot
  explain, like `S7` and `IDLE`, and `recordConflict` sends it to repair with no new
  rule. Delete `HANDOVER_S8` and the `to === "S8"` branch of `handoverFor`.
  (`endsIteration("S8")` becomes true as a side effect; harmless, because repair
  never goes through `applyState`.)
- `PromptContext` gains `scope: Scope`, `scopeRoot: string` and
  `otherScope: { scope: Scope; state: State; iteration: number | null } | null`.
  `statePrompt` header becomes
  `## Workflow state: S3 · iteration 4 · scope workflow` and one extra line:
  `- Scope: workflow (root workflow/). project is the other scope, in S4 · iteration 3; it is frozen until you switch back.`
  The artifact paths in each state's copy already come from the context, so only the
  context changes.
- New `switchHandover(scope, state): string | null`: text for `S1`, `S2`, `S3`, `S4`
  (`S2`–`S4` say "the work on disk is unchanged; continue or report"), `null` for the
  rest. `handoverFor` is left for state-to-state moves only.
- Repair copy in `statePrompt`: unchanged.

### 3. `workflow/src/iteration-record.ts`

- `recordPathFor(sessionDir, scope)` → `<recordsDir>/<basename>.<scope>.json`.
- Additive, optional field `focus: Record<sessionId, { at: string }>`; `version`
  stays `3` and a file without `focus` reads as `{}`. No other format change.
- `markFocus(file, sessionId)` and `consumeFocus(file, sessionId): boolean`, mirroring
  `markClosed`/`consumeClosed`. Presence in *that scope's* file is what says which
  scope to focus — no scope value inside.
- Everything else is unchanged; every function already takes the file path.

### 4. `workflow/src/artifacts.ts` — no change

Verified: `startIteration`, `markPlan`, `nextIterationId`, `planFileIterationId`,
`archivedIds` all take their paths as inputs. Nothing in it knows a scope.

### 5. `workflow/src/extension.ts` — the bulk

State:

- `const states: Record<Scope, State>` and `let current: Scope`, with `state()` /
  `setState(next, scope)` helpers; every existing `state` read becomes `state()`.
- `blockedBy`, `quickPass`, `heldIteration`, `lostIterationNoticed` become
  `Record<Scope, …>`.
- `persist` appends `{ scope: current, state: state(), at }`; `restoreStates(ctx)`
  reads the last entry per scope and takes `current` from the last entry's `scope`,
  defaulting both to `project` (an entry without `scope` is a project entry, so
  existing sessions resume unchanged).
- `recordPath(ctx, scope)` and every call site passes the scope it is about.
- `applyState(ctx, next, scope = current)`: record/mark/clear/update for **that**
  scope; UI side effects (selector on `S7`, label, tools, prompt) only when
  `scope === current`.

Scope switching:

- `switchScope(ctx, to)`: error in repair or when disabled; `ctx.abort()` when not
  idle (same as `/workflow improve` today); if `states[to] === "IDLE"` set it to
  `S1` and send the `switchHandover` turn, otherwise keep the state and send
  `switchHandover` only when it is agent-owned (`S2`–`S4`); persist, refresh, notify
  with the scope and state.
- `/workflow` verbs: `improve` → `switchScope("workflow")`, new `project` →
  `switchScope("project")`, both noop-with-warning when the scope is already
  current; `enable`/`disable` unchanged and still session-wide. Bare `/workflow`
  reports both scopes: the current one with state, iteration, block, and the other
  with its state and iteration.
- `openSelector`: first option — new label *Work on the workflow* — calls
  `switchScope("workflow")`; *Back to idle* calls `applyState("IDLE")` as today. In
  the workflow scope's own `S7` the first option is therefore a noop with a warning,
  exactly like `/workflow improve` there; the selector content does not vary by scope.
- Switching **into** `S7` does not open the selector, like a restart: the state waits
  for `/proceed`, which reopens it (already the spec's rule for `S7`).
- `/proceed s`: reads the **current** scope's record; before switching sessions it
  calls `markFocus(recordPath(ctx, holderScope), holder.sessionId)`.
- `session_start`: `consumeFocus(recordPath(ctx, s))` for each scope, first hit wins
  → set `current` and notify (`"Focused the <scope> scope, where iteration <id> is
  open."`); then the existing resume/consistency work per scope, with every notice
  naming its scope. `CLOSED_NOTICE` names the scope.
- `checkConsistency`: loops both scopes — closed tombstone, record conflict
  (repair), re-create in `S2`/`S3` of that scope, lost-record notice for that scope.
  First conflict enters repair and stops.
- `enterRepair`: unchanged; it stays an overlay that does not persist and does not
  touch either scope's state. Delete the S8-specific notices in `applyState` and
  `checkConsistency` (there is no `S8` → `IDLE` any more).
- `editAllowed` / `editDeniedReason`: `specs`/`plan` against the current scope's
  paths; `any` → `editableInScope(cwd, scope, abs)`; `workflow` (repair) unchanged.
  Denial messages name the scope directory.
- `traceRequest` adds `scope: current`.
- `workflow_state`: the `[workflow]` head names the scope and both records; the body
  is `statePrompt` for the current scope. Both `before_agent_start` and
  `context_with_system` build the section from `state()`. While disabled it keeps
  reporting that nothing governs and names the scope it would resume in.
  `PromptContext.otherScope` is `null` only in repair mode, which has no scope.

### 6. Tests

- New `workflow/test/scope.test.ts`: `rootOf`/`specsDirOf`/`planFileOf`/
  `archiveDirOf`/`templateFileOf` for both scopes; `editableInScope` — project
  accepts `src/a.ts`, `specs/a.md`, refuses `workflow/src/a.ts`; workflow accepts
  `workflow/src/a.ts`, refuses `specs/a.md` and `/elsewhere`.
- `workflow/test/machine.test.ts` — update in place:
  - `resolve("S8", "")` becomes an error; `S8` stays in the `/proceed q` and
    `/proceed n` error lists.
  - the handover matrix loses `to === "S8"` and `handoverFor("S8", "IDLE")`.
  - `label("S8", { repair: false })` → `S8 (REPAIR)`; `labelColor("S8", …)` →
    `"error"`; new cases for the scope marker and its composition
    (`S4 (IMPLEMENT · WORKFLOW · NO ITERATION)`, `S8 (REPAIR)` never marked).
  - `canOwnIteration` list drops `S8`; `chatEffect("S8")` stays `"chat"`;
    `policy("S8")` stays free shell + `edit: "workflow"`.
  - new: `switchHandover` per state, `statePrompt` header with scope and the
    other-scope line.
- `workflow/test/iteration-record.test.ts`: the two scope files are independent
  (take/clear/`lastIterationId` in one never touches the other); `markFocus` /
  `consumeFocus` round trip, second consume is false, a missing `focus` field reads
  as empty and `version` stays 3; the "a record may name …" lists drop `S8`.
- `workflow/test/artifacts.test.ts`: unchanged, must stay green.
- `workflow/test/extension.test.ts` — rewrite the tests that use `S8` as a working
  state, keeping their intent: `S7 → selector → S8` (~line 653; the selector now
  switches scope), the `improve`-makes-shell-free shortcut (~line 760), `S8 is
  limited to the workflow directory` (~725, becomes a repair test), `a lost iteration
  record in S8 is announced once and leaving ends nothing` (~947), `a quick pass
  after an iteration is not mistaken for a lost iteration record` (~971, same intent,
  different mechanism), `improve reaches S8 from every state` (~1031), `improve from
  S8 does not repeat the notice` (~1065). Add: `/workflow improve` lands in the
  workflow `S1` from `IDLE` and resumes a paused scope; `/workflow project` returns;
  both are noops in their own scope; both abort a running turn; both are refused in
  repair; `/proceed n` in one scope leaves the other scope's record and plan alone;
  two scopes blocked independently in `S1`; `/proceed s` targets the current scope
  and marks focus; `session_start` consumes focus and notifies; the `S2`/`S3`/`S4`
  edit boundary per scope; restore of both scopes plus `current` across
  `session_start`, `/workflow disable` + `enable`, and a restart; a trace line
  carries the scope; only repair enters `S8`.

### 7. `workflow/TODO.md`

One line: the README describes the pre-scope model; it moves to
`workflow/specs/workflow.md` and the first workflow-scope iteration rewrites it. No
other doc is touched in this iteration.

### 8. Local verification, then the hand-over into `S6`

Run `npm run check` (and the grep in Verification) and fix until green. When it is
clean, call `workflow_advance({ state: "S6" })` and hand the human the rollout
checklist below. The reload that loads this change happens in `S6`, before the
manual test: at that point the project record already names `S6`, so the session
resumes there under the new code.

### 9. Rollout — manual, no code (human runs it)

Before the reload that loads this change:

```
mv ~/.pi/agent/workflow/--Users-heartlabs-dev-prompt-yourself-prototype-journal-graph--.json \
   ~/.pi/agent/workflow/--Users-heartlabs-dev-prompt-yourself-prototype-journal-graph--.project.json
```

Then `/reload`, then `/workflow` must report two scopes: project in `S4`, workflow in
`IDLE`. (The old code may warn once that the record is missing in the seconds
between the move and the reload; it is expected and harmless — the file holds no
open iteration.)

Workflow-scope moves, same moment (they are manual per the spec, and the workflow
scope's first iteration needs them):

```
mkdir -p workflow/specs
mv workflow/README.md workflow/specs/workflow.md   # then write a short workflow/README.md pointer
mv workflow/PLAN.md   workflow/archive/PLAN-0.md
```

After this iteration reaches `S7` (so `S6` can still read the spec in place):

```
mv specs/workflow-scopes.md workflow/specs/workflow-scopes.md
```

and delete its *One-time moves* section, as the spec itself asks. From then on the
spec is `workflow/specs/workflow-scopes.md`, which is what this plan's archive entry
refers to.

### 10. Not in this iteration

- Rewriting the plugin's spec/README, its manual-checks list and `GOTCHAS.md` — the
  first workflow-scope iteration does that, in the workflow scope.
- Any scope configuration, a third scope, state renumbering, or changes to `S1`–`S7`
  beyond the scope they apply in.

---

## Verification

1. `cd workflow && npm run check` — typecheck and the whole suite green, existing
   tests included. This is the mandatory step for a compilation-adjacent change.
2. `cd workflow && npx tsc --noEmit` separately, so a type error is not buried in
   test output.
3. `grep -n "S8" workflow/test/*.ts` — afterwards only repair assertions and the
   state lists that must keep `S8` (`/proceed q` and `n` errors, policy, chat) may
   match. No test may assert a transition *into* `S8`.
4. Nothing in this plan needs `sample-journal/` or `sample-journal-25/`; no
   compilation is implied, and none will be run.
5. Manual, after the rollout and `/reload` (`S6`):
   - `/workflow` reports both scopes; the project scope still shows this iteration.
   - `/workflow improve` → workflow `S1`, badge `S1 (ALIGN · WORKFLOW)`, the agent
     asks what should change in the plugin; `/workflow project` → back to `S4`
     unchanged.
   - `S4` in the workflow scope may edit `workflow/src/extension.ts`; `S4` in the
     project scope refuses it. `S2`/`S3` write to their own scope's spec dir and
     `PLAN.md`.
   - `/workflow improve` never lands in `S8`. `S8` appears only as `S8 (REPAIR)`,
     with every command rejected.
   - Repair still triggers (hand-edit the project record to name another session's
     id) and is cleared by a restart, as before.
   - Two sessions: blocking, the `S6` switch/close dialog and `/proceed s` behave per
     scope and name it; the focus notice appears in the switched-to session when it
     was in the other scope.
6. Not verified by this plan: the README's existing manual-checks list is stale from
   the moment the change lands until the workflow scope rewrites it. That is stated,
   not fixed, here.
