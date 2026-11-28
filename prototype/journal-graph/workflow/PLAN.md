# Plan — iteration 2

> completed 2026-11-28

Technical plan for the work of this iteration. The spec is in `specs/`; where this
plan and a spec disagree, the spec wins and we stop.

- One iteration only. Every step concrete and verifiable.
- Do not plan past the spec. A gap is a spec problem: take the work back with
  `workflow_advance({ state: "S1" })`.
- This file is replaced when the next iteration starts. The finished plan is moved
  to `archive/PLAN-<id>.md`.

Spec: `specs/spike-iterations.md` (new) and the `Spike artifacts` bullet in `specs/workflow.md`.

## Scope

The whole implementation is one behaviour: **the plugin deletes `<scope root>/spike-scratch/` when
an iteration ends.** Nothing else from the new spec is code — the folder is created by the agent, its
`.gitignore` is written by the agent, the spec is archived by the agent, and no state prompt mentions
spikes.

Two endings, exactly as the spec names them: entering `S7`, and `/proceed n`. Not a scope switch, not
any other move.

Not in this scope: a tool that creates the folder, plugin-written `.gitignore`, automatic archiving
of the spike spec, any prompt text, any repair-mode check for a leftover folder.

## Steps

1. **Constants and helper in `src/artifacts.ts`.** `export const SCRATCH_DIR = "spike-scratch"` next
   to `PLAN_FILE`/`ARCHIVE_DIR`, and `export function clearScratch(scopeRoot: string): void` that
   removes `join(scopeRoot, SCRATCH_DIR)` recursively. It never throws: a missing folder is the
   normal case (`force: true`), and an unexpected filesystem error is swallowed, because cleanup may
   never break a state transition. One short comment saying that.

2. **Call site — completing the iteration.** In `applyState` (`src/extension.ts`), inside the
   existing `if (next === "S7")` block, call `clearScratch(rootOf(ctx.cwd, scope))` next to
   `markPlan`. It must stay **before** the `if (scope !== current) return;` early exit, so an
   iteration that ends in the other scope is cleaned too.

3. **Call site — aborting the iteration.** In the `/proceed n` branch (`outcome.kind === "abort"`,
   next to `markPlan(..., "aborted", ...)` and `clearIterationRecord`), call
   `clearScratch(rootOf(ctx.cwd, scope))` for the scope being abandoned. `/proceed n` in a quick pass
   has no iteration, but the folder may still exist from its `S4`; deleting it there is the same
   action and costs nothing.

4. **Leave every other transition alone.** No call in `switchScope`, in `endsIteration`, in
   `enterRepair`, or in `applyState` for anything but `S7` — a paused iteration must find its
   workbench when it resumes.

5. **Tests in `test/extension.test.ts`**, using the existing `setup()` (its `root` is the project
   scope root) and helpers (`walkToS3`, `h.command`):
   - `S7 clears the scratch folder` — create `root/spike-scratch/throwaway.js` plus its
     `.gitignore`, walk to `S6`, `/proceed` into `S7`, assert the folder no longer exists and the
     state is `S7`.
   - `/proceed n clears the scratch folder` — create it, `walkToS3`, `h.command("n")`, assert gone
     and state `S1`.
   - `a scope switch keeps it` — create it, `/workflow improve`, assert it still exists and the
     project scope's state is unchanged.
   - `a missing folder is not an error` — no folder at all, `/proceed` into `S7`, assert `S7` and no
     throw.
   - `scopes are cleaned independently` — create `root/spike-scratch/` and
     `root/workflow/spike-scratch/`, end the workflow scope's iteration at `S7`, assert the project
     scope's folder survives. (If the harness cannot hold two scopes in one context, fall back to a
     unit test of `clearScratch` on a temp dir instead of the integration test.)

## Verification

- `cd workflow && npm run check` — typecheck plus the full suite. The suite must pass with 0
  failures; its count is the baseline plus the new tests (last measured in this session: 175, so
  180). If the baseline turns out to be different, record the real number in the report instead of
  forcing this one — the requirement is that no existing test changed its expectation.
- The four (or five) new tests are named in the output, so their presence is visible in the test
  log, not only in the diff.
- `grep -n "clearScratch" src/extension.ts` shows exactly the two call sites, both in endings — that
  is the spec's "not on a scope switch" checked by reading, since no test can prove the absence of a
  call everywhere else.
- Manual sanity, no compile needed: with the plugin reloaded, create `workflow/spike-scratch/`, walk
  to `S7`, and see it gone. If the session is not reloadable in this iteration, say so in the report
  and leave it to `S6`.

## Assumptions

- `rootOf(cwd, scope)` (`src/scope.ts`) is the only path logic needed: it already returns the
  project root or `<project>/workflow`. (Verified while writing this plan.)
- `/proceed n` and `S7` are the only two places an iteration ends — checked in `src/extension.ts`:
  `markPlan(..., "completed")` in `applyState`, `markPlan(..., "aborted")` in the abort branch.
- The test harness's `setup()` exposes `root` as the project scope root, which is where the scratch
  folder has to appear for the project-scope tests.
