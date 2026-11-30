# Workflow — two scopes

## Context

The workflow plugin governs one project with one state machine: one iteration at a
time, one spec directory, one plan, one archive. The plugin itself is developed in
the same repository, and today that work happens outside the workflow — in a single
free-form state (`S8`) that is neither gated nor recorded.

We want the plugin developed *under* the workflow it implements, in the **same pi
session** as the prototype, with both tracks fully independent: own iteration, own
spec, own plan, own archive, own numbering.

This file is the **scope model**: what a scope is, what each one owns, how a session
switches, the boundary between the two, and what a session stores per scope. The
state machine itself — states, gates, coordination, UX — is specified in
[`workflow.md`](./workflow.md).

## Scope

A **scope** is a name plus a root directory, and it is the unit of the workflow.
There are two, fixed in the plugin and not configurable:

| scope | root | specs | plan | archive |
| --- | --- | --- | --- | --- |
| `project` | `.` | `specs/` | `PLAN.md` | `archive/` |
| `workflow` | `workflow/` | `workflow/specs/` | `workflow/PLAN.md` | `workflow/archive/` |

- Every artifact path of a state is relative to the **current scope's root**. This is
  the only thing a scope changes about the state machine.
- The plan template is not scoped: both scopes start from
  `workflow/templates/PLAN.md`, which is part of the plugin definition, not of a
  project.
- A scope is a complete workflow: its own iteration numbering, its own open
  iteration, its own specs, plan, archive, blocking and quick passes. Nothing is
  shared between the two except the plugin and the session.
- One plugin instance, one pi process. The working directory stays the project root;
  the workflow scope is a **virtual** root inside it, not a second pi session and not
  a second extension. Switching scopes does not restart or reload anything.

## What a scope owns

- **One iteration at a time, per scope.** A session may hold an open iteration in
  each scope simultaneously — `S4` in the project scope and `S3` in the workflow
  scope is a legal pair — and each is separate: separate ids, separate records,
  separate plans, separate endings. `/proceed n` abandons the current scope's pass
  and touches nothing in the other.
- **A quick pass, per scope.** A pass with no iteration is a quick pass in the scope
  it runs in, with the rules that state already has.
- **Blocking, per scope.** A session can only be blocked in `S1`, and only in the
  scope whose iteration another session holds. Being blocked in one scope does not
  block the other; the notice and the error name the scope.
- **Its own consistency.** The iteration record is authoritative for the session that
  owns it, per scope. Repair mode is judged per scope: if any scope a session holds
  is in a state the plugin cannot explain, that session enters repair mode.

## S8 is repair mode only

`S8` keeps its number and loses every normal entry.

- There is **no** human or agent path into `S8`; it is entered only by repair mode.
  The `G8` edge and the `/workflow improve` edge are gone from the state machine.
- The badge is always `S8 (REPAIR)`. The word is no longer chosen between two things.
- Repair mode is unchanged otherwise: session-wide and not per scope, memory-only,
  edits limited to `workflow/`, every state command and `workflow_advance` rejected,
  cleared by restarting pi, `/workflow disable` kept as the escape.
- While a session is in repair mode, the states it had in both scopes stay recorded
  and untouched; after a restart it resumes in the scope that was current.

`S7`'s selector keeps two options. The first one — previously *Improve the workflow*,
which led to `S8` — now switches to the workflow scope: **Work on the workflow**. The
second stays *Back to idle*, which is the `IDLE` of the current scope. Both are the
same switch as the two commands below, so neither starts a turn either.

## Switching

One current scope per session; the other is frozen, not ended.

- **`/workflow improve`** switches to the workflow scope and resumes it exactly where
  it was left, **`IDLE` included**. Running the command is the intent to *be* in the
  workflow scope, not to start work there: the human's next message is the go, which is
  what entering an `IDLE` scope always means. In the workflow scope already: a noop with
  a warning.
- **`/workflow project`** switches back and resumes the project scope **as it is,
  `IDLE` included**. It is a noop with a warning when the project scope is already
  current.
- The two are **one switch in both directions**: only the scope they name differs, and
  the `S7` selector's *Work on the workflow* is the first of them. No switch moves a
  scope's state, turns `IDLE` into `S1`, or resets a paused state.
- A switch **aborts a running turn** first: the prompt in flight was built for the other
  scope and its permissions. What it writes afterwards is written from an idle session.
- **A switch starts no turn, in any state.** Switching is the human moving to speak, so
  a turn would either get in front of the message they came to type or ask them
  something they did not ask. A switch writes one line and stops: for `S1`–`S4` it says
  the session is in the `<scope>` scope, still in `<state>`, and the work on disk is
  unchanged — continue it when the human says to; for `S5`, `S6` and `S7` it is the
  state's ordinary notice; for `IDLE` it writes nothing at all. The agent's next turn is
  then the human's next message, read with that state's own prompt, so a paused `S2`–
  `S4` waits for the human instead of resuming on its own (see Handover in the workflow
  spec).
- Both commands are available in every state, from either scope. Neither works in
  repair mode, where every state command is rejected, or while the workflow is
  disabled.
- **`/workflow`** with no argument and **`workflow_state`** report both scopes: the
  current one with its state, iteration, block and commands, and the other one with
  its state and iteration.
- **`/proceed s`** targets the holder of the *current* scope's iteration. If the
  session it switches to is currently in the other scope, the switch also makes the
  iteration's scope current there, with a notice; the scopes are not otherwise
  re-ordered.

## The scope boundary

- `S2` may edit `.md` files directly under the current scope's specs directory, `S3`
  only the current scope's `PLAN.md`, and `S4` any file under the current scope's
  root.
- `workflow/` belongs to the workflow scope. The project scope may **not** edit it,
  including in `S4`: the boundary between the two tracks is what the second scope is
  for.
- As always, this is enforced for the edit tools; `S4` and `S8` have free shell
  access, so the boundary is a rule, not a sandbox.

## Records

- The iteration record of a scope is `<project-slug>.<scope>.json` in
  `<agent-dir>/workflow/`. One record namespace per scope, because a scope is the
  unit of work; a record file never contains another scope's iteration.
- `closed` tombstones live in the record file of the scope whose `S6` dialog did the
  closing. Closing a session backstage resets that session in that scope only, with a
  notice naming the scope; its other scope keeps running.
- Iteration ids are per scope and never reused, derived from that scope's archive,
  its plan header and its own record. The workflow scope starts at 1.
- The request trace stays one unscoped file per project,
  `<project-slug>.requests.jsonl`; every line names the scope it was written in, so
  the cache analysis keeps working across two scopes.

## Per-session storage

- The session record holds **one state per scope** plus the current scope. Restoring
  a session — a restart, `/reload`, `/workflow enable` — returns to the scope that was
  current and to the state each scope had.
- `/workflow disable` and the headless rules stay session-wide, not per scope: they
  turn the whole machine off and write nothing, so both scopes come back as they were.
- Everything else about a state — ownership, gates, handovers, "no inferred intent",
  busy-turn refusal, `workflow_advance` targets — is unchanged and applies inside
  whichever scope is current.

## Pi UX

- The badge shows the current scope's state. The workflow scope is marked in words:
  `S3 (PLAN · WORKFLOW)`, and `S4 (IMPLEMENT · WORKFLOW · NO ITERATION)` when it is
  also a quick pass. The project scope stays unmarked — it is the default, and the
  marker exists to stop you editing the wrong tree.
- `S8 (REPAIR)` carries no scope marker: repair is session-wide and edits `workflow/`
  regardless of scope.
- Being blocked is still colour and a notice, now naming the scope.

## Not in scope

- A third scope, or scopes as configuration.
- Renumbering states: `IDLE`, `S1`–`S7` keep their meaning and numbers.
- Any change to what `S1`–`S7` require, to the gates, or to the quick-pass rules
  beyond the scope they apply in.
- Any change to repair mode beyond losing its normal entry.