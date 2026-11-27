# Plan — iteration 1

> aborted 2026-11-27

Technical plan for the work of this iteration. The spec is in `specs/`; where this
plan and a spec disagree, the spec wins and we stop.

- One iteration only. Every step concrete and verifiable.
- Do not plan past the spec. A gap is a spec problem: take the work back with
  `workflow_advance({ state: "S1" })`.
- This file is replaced when the next iteration starts. The finished plan is moved
  to `archive/PLAN-<id>.md`.

## Steps

1. Verify the live state machine: S3 → S4 → S3 → S6, recording the badge, the tool set and the iteration record at each hop.
2. Abandon the pass at S6 with `/proceed n` and check the plan is marked `aborted` and the record cleared.
3. Start one more iteration and check this plan is archived as `archive/PLAN-1.md`.

## Verification

- Every hop visible in `workflow_state`, the iteration record and the active tool list.
- No file outside `workflow/` is modified.
