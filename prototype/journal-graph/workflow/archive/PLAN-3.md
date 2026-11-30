# Plan — iteration 3

> completed 2026-11-30

Two spec changes, one iteration:

1. `specs/workflow.md` — a message in `S2`/`S3`/`S4` no longer moves the machine; the
   `G3 → S1` edge is gone; the plugin no longer aborts a running turn on a message.
2. `specs/workflow.md` — every command-driven state change now writes one visible line
   into the transcript. It starts a turn only where the destination expects the agent
   to act (`S1 → S2`, `S2 → S3`, `S5 → S4`, switch into `S1`–`S4`); otherwise it is a
   notice without a turn. A change **into** `IDLE` writes nothing.

`specs/workflow-scopes.md` is already consistent: its switch bullet defers to Handover.

## Steps

### 1. Chat effect (`src/machine.ts`)

- Delete `"takeover"` from `ChatEffect` and its doc comment; the union is
  `"start" | "swallow" | "chat"`.
- `STATE_TABLE`: `chat: "chat"` for `S2`, `S3`, `S4` (today `"takeover"`).
  `IDLE: "start"`, `S7: "swallow"`, `S1`/`S5`/`S6`/`S8`: `"chat"` — unchanged.

### 2. Input handler (`src/extension.ts`)

- Delete the `effect === "takeover"` branch, and with it the `ctx.abort()` call: a
  message aborts nothing anywhere. `start` and `swallow` stay as they are.
- Fix the two stale comments that justify the handover with "in `S2`–`S4` the only way
  to give it a turn is a message, which takes the work back to `S1`"
  (`handoverFor`, `sendTurn`).

### 3. Notices (`src/machine.ts`)

- Add `notice: string` to `StateDef`: one sentence per state saying what to do — or not
  to do — there, reused by both notice entry points. Written for `S1`–`S7`; `IDLE` and
  `S8` never receive one.
- `noticeFor(from, to, opts: { scope: Scope; quickPass: boolean }): string | null` —
  returns `null` when `from === to` (no change, so nothing to
  announce: `/proceed n` in `S1` stays in `S1`), when `handoverFor(from, to)` is not
  `null` (those start a turn), and when `to` is `IDLE` or `S8`. Otherwise `Workflow
  moved to ${label(to, { repair: false, ...opts })}.` plus the destination's `notice` sentence — reusing
  `label` keeps `· WORKFLOW` and `· NO ITERATION` in the line and names no scope twice.
- `switchNotice(scope, state, quickPass: boolean): string | null` — `null` for `IDLE`
  and for `S1`–`S4` (`switchHandover` covers those), otherwise `Switched to the ${scope}
  scope, still in ${label(state, { repair: false, quickPass, scope })}.` plus the
  destination's `notice` sentence.

### 4. Sending (`src/extension.ts`)

- `sendNotice(ctx, content, details)` next to `sendTurn`: same message (`CHANGE_ENTRY`,
  `display: true`, `details` of the same shape `{ from, to }`) and the same idle /
  `waitForIdle` / `followUp` path, but `triggerTurn: false`.
- `announce(ctx, from, to)` replaces the current `handover()` helper: turn if
  `handoverFor` returns text, else notice if `noticeFor` does, else nothing.
- Call it from the three places a command moves the state:
  - the `move` / `start-iteration` case — covers `/proceed` and `/proceed q` from every
    valid state;
  - both `abort` branches (`/proceed n`, with and without an iteration) — `from` is
    already captured before `resolve`;
  - `switchScope` — `switchHandover`, else `switchNotice`, else nothing.
- No notice from `applyState` itself: `session_start`, the closed-backstage drop and
  repair mode are not command-driven changes.

### 5. Prompt text (`src/machine.ts`, `copy()`)

Replace the guideline `"Any message from the human here returns to S1; what you wrote
stays on disk."` in `S2`, `S3`, `S4`:

- `S2`: a message stays in `S2`; a request to change the spec is an edit in place; the
  only way back to `S1` is `/proceed n`, and it aborts the iteration.
- `S3`: a message does not move the state; whether it means the plan must change is the
  agent's judgement, and `workflow_advance({ state: "S1" })` is the way back that keeps
  the iteration.
- `S4`: the same, with `workflow_advance({ state: "S3" })`.

### 6. Tests

`test/machine.test.ts`

- Chat matrix: `S2`/`S3`/`S4` are `"chat"`, not `"takeover"`.
- Handover matrix unchanged in substance, re-stated as: exactly the four turn edges are
  non-null.
- New: for every command-driven change reachable from `resolve()` (iterate the table
  with `""`, `"q"`, `"n"`, not a hand-written list) `noticeFor` returns text **iff**
  the change moves the state, is not a handover, and does not end in `IDLE`/`S8`;
  `switchNotice` likewise for `S5`/`S6`/`S7` and `null` for `IDLE` and `S1`–`S4`.
- Prompt: the S2–S4 guidelines no longer match `/returns to S1/` and do mention the
  respective behaviour (`edits in place`, `workflow_advance`).

`test/extension.test.ts`

- `chat` describe: the existing `S2`-takes-over test becomes: `h.input` in `S2` leaves
  the state `S2`, the iteration record untouched, and `state.aborts` unchanged — and the
  same for `S3` and `S4`.
- Notices: `/proceed q` from `IDLE` and from `S6` → one message, `triggerTurn: false`;
  `/proceed n` in `S3` → one message, `triggerTurn: false`; `S6 → S7` via `/proceed` →
  one message, `triggerTurn: false`; `S7` selector *Back to idle* → no message; switch
  into `S5` → one message, `triggerTurn: false`; switch into `IDLE` → no message; the
  existing handover assertions (`S1 → S2`, `S2 → S3`, `S5 → S4`, switch into `S1`–`S4`)
  still show `triggerTurn: true`.

## Verification

- `cd workflow && npm run check` — typecheck plus the full suite, green.
- Each spec sentence maps to a test: chat-stays (step 1 + chat matrix), no abort (step 2
  + `aborts` assertion), the turn/notice/silent split (step 3 matrices), the call sites
  (step 4 tests), the prompt change (step 5 assertions).
- By hand in the TUI after `/reload`, spec manual check 14: a message in `S2`/`S3`/`S4`
  keeps the badge and aborts nothing; `/proceed q` from `IDLE` and from `S6` shows one
  notice line and starts no turn; `/proceed n` in `S3` shows the abort notice; a change
  into `IDLE` shows nothing.

## Not covered

- The notice sentences are prose: correctness is by reading, not by a test.
- The cost of one extra transcript message per transition stays unmeasured
  (`CACHE.md`); this plan neither improves nor claims to improve it.
- A message typed mid-turn relies on pi's own delivery, which the test double cannot
  emulate — verified only by hand, and not claimed by a test.
