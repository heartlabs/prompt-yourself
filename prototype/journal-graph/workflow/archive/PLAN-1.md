# Plan — iteration 1

> completed 2026-11-27

Iteration 1 in the workflow scope. The spec is `workflow/specs/workflow.md`; the scope
model it runs in is `workflow/specs/workflow-scopes.md`.

**Goal** — make the written record true and fix the one behaviour the new spec changes.
Docs plus one behaviour; no other code.

**Already landed before this plan, and not in it** — `/workflow repair` in the code and in
`specs/workflow.md` (the spec part was done in `S2` of this iteration); repair mode lends
`edit`/`write`/the shell and records nothing; `toolBaseline` returns an *unknown* baseline
instead of adopting a governed set.

## Steps

### 1. `/workflow project` must not start work — `workflow/src/extension.ts`

- `switchScope(ctx, to, options?: { start?: boolean })`: only with `start: true` does an
  `IDLE` target become `S1` (`if (options?.start === true && states[to] === "IDLE")`).
- Callers: `/workflow improve` and the `S7` selector's *Work on the workflow* pass
  `{ start: true }`; `/workflow project` passes nothing.
- Nothing else changes: the abort, the `persist`, the focus path, the handover choice
  and the notice stay exactly as they are.

### 2. Tests — `workflow/test/extension.test.ts`

- In `improve switches to the workflow scope from every state and leaves the project
  alone`, the return assertion becomes `stateOf(state) === setupState` for every state,
  `IDLE` included — no `S1` special case.
- New test: leave the project scope in `IDLE`, switch to the workflow scope, then
  `/workflow project` — the scope is back in `IDLE`, the badge reads `IDLE`, and no
  turn was started (`h.messages` unchanged).
- Keep: `/workflow improve` from a project `IDLE` still lands in `S1 (ALIGN · WORKFLOW)`
  with one turn. That is the existing behaviour and one of the existing assertions.

### 3. `workflow/TODO.md`

- Delete the `## Spec vs code` entry: the spec now describes what the code does.
- The intro line still says the spec is `README.md`; it becomes `specs/workflow.md`.
- Record the one gap this iteration does not close, and name it precisely: a session whose
  baseline is **unknown** — first seen while the plugin already governed it — can never edit
  again until the human restores the tools while the workflow is off (`/workflow disable`,
  `/reload`, `/workflow enable`). The plugin will not guess, because guessing is what handed a
  session tools it never had. It names `toolBaseline` in `src/extension.ts` and the recovery.

### 4. `workflow/CACHE.md`

- Trace path `<agent-dir>/workflow/<session-dir-slug>.requests.jsonl` →
  `<project-slug>.requests.jsonl`, and the field list gains `scope`.
- `README.md` → Running the plugin → `workflow.md` → Running the plugin.
- The quoted test count is stale; replace it with the current number.

### 5. `workflow/README.md` (pointer)

Name both spec files: `specs/workflow.md` (the machine) and `specs/workflow-scopes.md`
(the scope model).

### 6. Verify

See Verification. No step is done until the suite is green.

## Verification

1. `cd workflow && npm run check` — typecheck plus **171** tests green (170 now, plus
   the one new test). Nothing here needs `sample-journal` or `sample-journal-25`.
2. `grep -rn "session-dir-slug\|IMPROVING\|by the same rules" workflow/CACHE.md
   workflow/GOTCHAS.md workflow/README.md workflow/TODO.md workflow/specs/` → no hits.
   Deliberately scoped to the living docs: this plan and the archives may quote the old
   strings, and they are history, not claims.
3. `grep -n "Nothing open" workflow/TODO.md` → no hit; the new gap names
   `src/extension.ts`, `toolBaseline` and the unknown baseline.
4. Read the four docs back and check each claim against the code: `/workflow`,
   `workflow_state`, the badge and the record/trace paths are the ones the docs name.
5. Manual, after `/reload` at `S6`: `/workflow project` returns to the project scope's
   `S6` with **no** handover turn, `/workflow improve` returns to the workflow scope's
   `S6` with none, and the badge changes scope word only. The `IDLE` case is the new
   test's job, not a hand check.

## Not in this iteration

- The tool capture itself: fixed before this iteration started — `toolBaseline` returns an
  unknown baseline instead of a governed one, and repair mode lends tools without recording
  them. Only the gap recorded in step 3 remains.
- Any other code change, or any behaviour the two specs do not describe.
- The project scope: still frozen in `S6`, iteration 3, until the human switches back.
