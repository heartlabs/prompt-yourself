# Plan — iteration 7

> completed 2026-11-30

One behaviour change, already written into the specs in `S2`:

- **A scope switch starts no turn, in any state**, and the two switches are one switch.
  `/workflow improve` resumes the workflow scope as it is left — `IDLE` included, with the
  badge reading `IDLE (WORKFLOW)` — and writes nothing there. A switch into `S1`–`S4`
  writes the scope line ("still in `S3` (PLAN) … the work on disk is unchanged") as a
  **notice**, not a turn; `S5`–`S7` keep their existing notice; `IDLE` writes nothing. The
  `Switched from the … scope to the … scope: …` notification stays.

The spec files are already correct (`specs/workflow.md`, `specs/workflow-scopes.md`); do
not touch them. Where this plan and a spec disagree, the spec wins and we stop.

## Steps

### 1. One line per switch (`src/machine.ts`)

Replace `switchHandover(scope, state)` and `switchNotice(scope, state, quickPass)` with a
single exported `switchLine(scope, state, quickPass)`:

- `const where = label(state, { repair: false, quickPass, scope })` and
  ``const head = `Switched to the ${scope} scope, still in ${where}.` `` — so `· WORKFLOW`
  and `· NO ITERATION` stay in the line.
- `S1`: `` `${head} Nothing is written yet; the human's next message is the go.` ``
- `S2`: `` `${head} The spec on disk is unchanged; continue it when the human says to, or report where you stopped.` ``
- `S3`: the same sentence with `plan` instead of `spec`.
- `S4`: the same sentence with `work` instead of `spec`.
- `S5` / `S6` / `S7`: `` `${head} ${STATE_TABLE[state].notice}` `` — the same sentence
  `noticeFor` uses.
- `IDLE` and `S8`: `null`.
- Rewrite the doc comment above it: a switch moves no state machine and starts no turn, so
  it produces at most one line, and `IDLE` produces none.
- `STATE_TABLE` is untouched: the per-state `notice` sentences are still wanted by
  `noticeFor`.

### 2. `switchScope` (`src/extension.ts`)

- Delete the `options?: { start?: boolean }` parameter and the
  `if (options?.start === true && states[to] === "IDLE") states[to] = "S1";` line.
- Replace the `switchHandover` / `sendTurn` branch with:
  `const line = switchLine(to, states[to], quickPass[to]); if (line) await sendNotice(ctx, line, { from, to, state: states[to] });`
- Keep everything else exactly as it is: the repair guard, the already-current warning,
  `ctx.abort()`, `current = to`, `persist`, `refreshBlocked`, `checkConsistency`,
  `syncTools`, `syncLabel`, and the `ctx.ui.notify` at the end.
- Rewrite the doc comment above `switchScope`: both switches are the same, a switch
  resumes the target scope as it is, aborts a running turn, and starts none.
- Update the two callers and their comments:
  - the `S7` selector's *Work on the workflow* → `await switchScope(ctx, "workflow")`;
  - the `/workflow` command's `improve` / `project` branch →
    `await switchScope(ctx, verb === "improve" ? "workflow" : "project")`, and drop the
    now-false "only `improve` is the intent to work" comment.
- Fix the import list (`switchHandover`, `switchNotice` → `switchLine`).
- `sendTurn` stays: `announce` still starts turns for the `proceed` edges.

### 3. Tests — `test/machine.test.ts`

Rewrite the `scope switching` describe around `switchLine`:

- Non-null for `S1`–`S7`; `null` for `IDLE` and `S8`.
- `S1`–`S4`: names the scope (`/workflow scope/`, `/project scope/`), matches
  `/still in S3/`, matches `/unchanged/` for `S2`–`S4`, matches `/next message is the go/`
  for `S1`, and matches nothing like `/started/` — the line must not claim a start.
- `S5`–`S7`: matches the label and the state's `notice` sentence.
- Import change: `switchHandover, switchNotice` → `switchLine`.

### 4. Tests — `test/extension.test.ts`

- `a switch into a conversation state is a notice, not a turn` (≈946): capture
  `const before = h.messages.length` before `improve` and assert it is unchanged after it
  (an idle workflow scope writes nothing); the project-`S5` notice assertions stay.
- `improve switches to the workflow scope from every state and leaves the project alone`
  (≈1512): the badge becomes `IDLE (WORKFLOW)` for every setup state, and the switch adds
  no message at all (`const before = h.messages.length` before it, equal after). The
  record assertions stay.
- `a return to the project scope starts nothing` (≈1545): retitle to cover both
  directions — the idle workflow scope stays `IDLE (WORKFLOW)` with no message and the
  notification names it; the return leaves the project `IDLE` with no message.
- `improve aborts a running turn, waits for it, then notifies` (≈1562): retitle to
  `improve aborts a running turn and starts none`. Assert `state.aborts === 1`, badge
  `IDLE (WORKFLOW)`, `h.messages.length === 0`, `state.idleWaits === 0` (nothing is
  written, so nothing has to settle first), and the notification in `state.notes` names
  `IDLE (WORKFLOW)`.
- `improve in the workflow scope is a noop with a warning` (≈1574): `h.messages.length`
  stays `0` across both calls; the warning assertion stays.
- `each scope starts and ends its own iteration` (≈2162),
  `the boundary is the scope's root` (≈2191),
  `a scope can be worked on while the other one is blocked` (≈2220): `improve` now lands
  in the workflow `IDLE`, so each needs one extra `h.command("")` to reach `S2`; fix the
  `// workflow S1` comments to match what the commands now do.
- `a focus mark brings the session back into the scope it was asked for` (≈2232): the
  badge after `improve` is `IDLE (WORKFLOW)`.
- `both scopes and the current one survive a restart` (≈2246): add one `h.command("")`
  after `improve` so the workflow scope is in `S1` before the restart; the remaining
  assertions then hold unchanged.
- `the request trace names the scope` (≈2263): add one `h.command("")` after `improve`,
  so the traced request is `S1` as asserted.
- `improve refuses while disabled` and `repair mode refuses both switches`: unchanged.
- `a scope switch keeps it for the paused iteration` (≈2123): unchanged — it asserts the
  scratch folder survives a switch, which is still true.

### 5. `workflow/TODO.md`

Nothing to change: it has no entry about switch turns. Step: read it and confirm no stale
claim; do not add one.

## Verification

- `cd workflow && npm run check` — typecheck plus the full suite, green.
- `grep -rn "start: true\|switchHandover\|switchNotice" workflow/src workflow/test` — no
  match; only `switchLine` remains.
- Spec mapping, one test per sentence:
  - `IDLE` stays `IDLE`, badge `IDLE (WORKFLOW)`, nothing written, no turn → step 4
    (`improve switches …`, `a return …`, `improve aborts …`).
  - `S1`–`S4` get the scope line as a notice, no turn → step 3 (`switchLine` matrix) and
    step 4 (`a switch into a conversation state …`, plus the `/workflow project` return
    into a project `S5`).
  - `S5`–`S7` keep their notice, no turn → step 3.
  - A running turn is aborted first → step 4 (`aborts`, `idleWaits`).
  - The notification names the resulting label → step 4.
- By hand in the TUI after `/reload` (spec manual check 12):
  1. From project `IDLE`: `/workflow improve` → badge `IDLE (WORKFLOW)`, notification, no
     transcript line, no turn. Then type a sentence → `S1 (ALIGN · WORKFLOW)` and the
     agent answers that sentence.
  2. Walk the workflow scope to `S3` (`/proceed`, `/proceed`), `/workflow project`, then
     `/workflow improve` → badge `S3 (PLAN · WORKFLOW)`, exactly one line *Switched to the
     workflow scope, still in S3 (PLAN). The plan on disk is unchanged …*, and no turn
     until something is typed.
  3. From project `S7`: *Work on the workflow* → the workflow scope, no turn.

## Not covered

- The line sentences are prose: correctness is by reading, not by a test.
- The command keeps its name: `/workflow improve` no longer starts work, and renaming it
  is a change the spec does not ask for.
- A message typed while a turn runs is still pi's own delivery, which the test double
  cannot emulate.
- `CACHE.md` cost accounting: one fewer transcript message per switch, unmeasured here.
