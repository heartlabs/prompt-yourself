# Plan — iteration 5

> completed 2026-11-30

Technical plan for the work of this iteration. The spec is in `specs/`; where this
plan and a spec disagree, the spec wins and we stop.

- One iteration only. Every step concrete and verifiable.
- Do not plan past the spec. A gap is a spec problem: take the work back with
  `workflow_advance({ state: "S1" })`.
- This file is replaced when the next iteration starts. The finished plan is moved
  to `archive/PLAN-<id>.md`.

## Steps

This iteration writes no code. Iteration 4 implemented and tested the `/proceed` key; what is left
is behaviour that only a live terminal can show, and a walkthrough of the states is the work. The
plan says so explicitly so the archived plan records why an iteration had no diff.

1. **Prove the tree is green before claiming anything.** `cd workflow && npm run check` — typecheck
   plus the whole suite (197 tests as of iteration 4). Nothing about this iteration may be reported
   as verified if that is not green.
2. **Hold `S4` open with a long-running command.** Run `sleep 45` so a real mid-turn window exists,
   long enough for the human to type and press. Two behaviours are being observed there, both
   already specified and covered by tests that fake the state:
   - a chat message mid-turn stays chat: no state change, no abort, queued into the running turn;
   - the `/proceed` key mid-turn is refused with the mid-turn line, changes no state, and leaves the
     editor text exactly as it was.
3. **Advance `S4` → `S6`** when the window has passed. There is no code to complete; the exit proof
   is step 1.
4. **Hand the manual checks to the human in `S6`**: the badge and state after `/reload`,
   `/hotkeys` listing both keys, and `S6` → `/proceed` → the `S7` selector → *Back to idles*.

**Constraints.** No edits to `src/`, `test/` or `specs/` in this iteration. If an observation
contradicts the spec — the key advancing mid-turn, text lost or duplicated, the badge moving on its
own — stop and report it; fixing it is a spec change and therefore a new iteration, not a patch
here.

## Verification

- `npm run check` green (step 1), reported with its test count.
- The human's observations are recorded verbatim in the report: what the badge did, the exact
  refusal line, and whether the editor text survived the refused press.
- Nothing else is claimed: this iteration changes no file, so there is nothing else to prove.
