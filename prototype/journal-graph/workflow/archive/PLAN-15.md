# Plan — iteration 15

> completed 2026-12-11

Technical plan for the work of this iteration. The spec is in `specs/`; where this
plan and a spec disagree, the spec wins and we stop.

- One iteration only. Every step concrete and verifiable.
- Do not plan past the spec. A gap is a spec problem: take the work back with
  `workflow_advance({ state: "S1" })`.
- The finished plan moves to `archive/PLAN-<id>.md` when the iteration ends.
  The next iteration starts from this template again.

## Steps

Docs only. No file under `src/` or `test/` changes.

1. **`workflow/templates/PLAN.md`** — align the lifecycle of the plan with
   `specs/workflow.md` §Iterations: the plan is archived and the next iteration id
   allocated when an iteration *ends*, not when the next one starts.
   - Replace the last bullet with exactly these two lines:

     ```
     - The finished plan moves to `archive/PLAN-<id>.md` when the iteration ends.
       The next iteration starts from this template again.
     ```

   - Apply the same wording to the header of this file (`workflow/PLAN.md`), which
     still carries the old sentence.
   - Leave the other two bullets, the intro sentence and the `## Steps` /
     `## Verification` headings untouched.
   - Outcome that would invalidate this step: a spec sentence that still puts the
     archive or the allocation at the start of an iteration. None exists.

2. **`workflow/README.md`** — drop the reference to the deleted
   `specs/workflow-scopes.md` and stop enumerating the spec files.
   - Replace the "Two specifications: …" paragraph with one sentence pointing at
     `specs/README.md` as the map, plus the existing "where a spec disagrees with
     the code, the spec wins and we stop" rule.
   - Keep the `TODO.md`, `GOTCHAS.md` and `CACHE.md` pointers as they are.

3. **`workflow/PLAN.md`** — no action; this file *is* the plan. Checked before
   writing: iteration 14's plan consisted of the heading plus the template body and
   no steps, and `workflow/archive/` holds `PLAN-0` … `PLAN-12` with no `PLAN-14`.
   Replacing it therefore lost no plan.

4. **`workflow/TODO.md`** — deliberately untouched. It now holds its heading and one
   intro paragraph and no entries.

## Verification

Each gate runs in this order, on this working tree:

1. `grep -rn "workflow-scopes" workflow --include="*.md"` returns hits only under
   `workflow/archive/`, which keeps the history. Any hit in `workflow/README.md` or
   `workflow/specs/` is a failure of step 2.
2. Read `workflow/templates/PLAN.md` and `workflow/README.md` back, sentence by
   sentence, against `specs/workflow.md` §Iterations and `specs/README.md`. No claim
   in either file may contradict a spec sentence.
3. `cd workflow && npm run check` stays green. Both files changed are read by no
   test (`test/artifacts.test.ts`:18,33 and `test/extension.test.ts`:387,393 use
   their own template fixtures; `test/scope.test.ts`:45 asserts the template's path
   only), so a red run means something unrelated is broken: report it, fix nothing
   outside this plan.

Not run, and named as such in the report: no test executes a doc-only change, and
no behaviour is verified — the code still archives on the start of an iteration.

## Deferred, not part of this iteration

The spec now disagrees with the code in these places. They are recorded here so
they survive the emptied `TODO.md`; each needs its own iteration.

- Archive and id timing: `src/artifacts.ts`:136–190 archives `PLAN.md` and allocates
  the id inside the start transaction, and `src/extension.ts`:627–640 calls it on
  `S2`. `specs/workflow.md` §Iterations puts both at the end of an iteration.
- `src/artifacts.ts`:220 writes `> aborted <date>`; the spec says `> abandoned
  <date>`.
- The noun `pass` survives in `src/machine.ts`:83, :274, :324, :348,
  `src/extension.ts`:1181, :1248 and `test/machine.test.ts`:105, :107. The spec
  removed it.
- Stale spec pointers in comments: `src/iteration-record.ts`:4, `src/scope.ts`:4,
  `src/artifacts.ts`:4 (`Coordination` no longer exists), `test/scope.test.ts`:4.
- Spec-set minors, accepted as such: two `TODO` markers in `specs/glossary.md`, and
  `specs/README.md` naming its files in code spans instead of relative links.
