# Plan — iteration 11

> completed 2026-12-01

Technical plan for the work of this iteration. The spec is in `specs/`; where this
plan and a spec disagree, the spec wins and we stop.

- One iteration only. Every step concrete and verifiable.
- Do not plan past the spec. A gap is a spec problem: take the work back with
  `workflow_advance({ state: "S1" })`.
- This file is replaced when the next iteration starts. The finished plan is moved
  to `archive/PLAN-<id>.md`.

## Scope

One edge: `/proceed q` out of `S1` lands in `S5`. Agreed in `S1`, spec written in
`S2`. Excluded, by that agreement: the audit tables, the six-file classification,
the link graph, pointer lines, `## Context` regions, `artifacts.md`, the pronoun
and tense residue, `/proceed n` from `S1`, and a `TODO.md` entry for the
experiment, which the human judges independently.

## Steps

1. Done in `S2` — `workflow.md`: `S1` Transitions read `/proceed q` → `S5`, the
   `*Why:*` line follows the paragraph, and `S5`'s **Entered from** names `S1`.
   The restatement "a quick pass is entered only from `IDLE` or `G7`" is deleted.
2. Locate the transition table: `grep -rn "proceed q" src/` and
   `grep -rn "quick pass" src/`. Record the file and the shape of the entry.
3. Admit `q` in `S1`: `S1` + `/proceed q` → `S5`. Leave `IDLE`, `S6`, `S5` and
   `G7` unchanged. If the table derives `S5` from a shared case, say so and stop
   before widening it to states that must keep refusing.
4. Record before the transition is taken: a pass entered from `S1` keeps the
   record and id of an open iteration, and arrives without one when none is open.
   That is the spec's "keeps the record it arrived with", not new behaviour.
5. Test, in the file that already tests `/proceed q`:
   - `S1` with an open iteration + `q` → `S5`, state and record/id preserved;
   - `S1` with no open iteration + `q` → `S5`, no record created;
   - `S2`, `S3`, `S4` + `q` → still refused;
   - `S5` + `q` → still refused.
6. Re-wrap any line over 98 characters in `workflow.md`'s touched region. The
   shell was unavailable in `S2`, so this check has not run yet.

## Verification

- **V1** `npm run check` — 202 pass, 0 fail before the new tests, and the new
  test count after.
- **V2** `grep -rn "entered only\|quick pass is entered" specs/` returns nothing.
- **V3** `/proceed q` is stated in `S1`, `IDLE` and `S6` Transitions only;
  `S5`'s line still errors.
- **V4** the new test fails on the old table and passes on the new one — run it
  once before the code change if the harness allows.
- **V5** style gate A (long sentences) is 0 for `workflow.md`.
- **V6** `shasum` over `specs/` and `src/` compared with the pre-iteration value:
  only `specs/workflow.md`, the transition file and its test differ.
- **V7** nothing under `specs/` other than `workflow.md` is modified.

## Not in this plan

Checking that a quick pass entered from `S1` behaves like one entered from
`IDLE` beyond the record rule — that is `S6`'s manual test, and the human's.
