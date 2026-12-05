# Workflow — two scopes

The workflow runs in one of two scopes, fixed and not configurable. A **scope** is a name plus a
root directory. A scope is the unit of the workflow: it owns its iteration numbering, its open
iteration, its specs, plan, archive, blocking and quick passes. The human develops the plugin in the
workflow scope, so the workflow governs the work on the plugin. Both happen in the same session as
the prototype.

The machine itself — states, events, gates, coordination — is in `workflow.md`. This file is what a
scope adds or changes.

## Scope

| scope | root | specs | plan | archive |
| --- | --- | --- | --- | --- |
| `project` | `.` | `specs/` | `PLAN.md` | `archive/` |
| `workflow` | `workflow/` | `workflow/specs/` | `workflow/PLAN.md` | `workflow/archive/` |

- Every artifact path of a state is relative to the current scope's root. This is the only thing a
  scope changes about the state machine.
- Nothing is shared between the two except the harness and the session.
- One harness instance, one process. The working directory stays the project root. The workflow
  scope is a virtual root inside the project root, not a second session and not a second copy of the
  harness. Switching scopes restarts and reloads nothing.

## What a scope owns

- **One iteration at a time** — one record, one id, one plan, one ending. A session MAY hold an open
  iteration in each scope at the same time. `S4` in the project scope beside `S3` in the workflow
  scope is a legal pair.
- **Blocking** — a session is blocked only in `S1`, and only in the scope whose iteration another
  session holds. The other scope stays free, and the notification names the scope.

## Switching

One current scope per session; the other is frozen, not ended. Two events change the scope and
nothing else:

- **`human: work on the workflow`** switches to the workflow scope and resumes the scope exactly
  where the scope stopped, `S1` included.
- **`human: work on the project`** switches back and resumes the project scope as the scope stands,
  `S1` included.
- The two events are one switch in both directions: only the scope that the event names differs.
- `S7` exits through `human: work on the workflow`, which ends the pass there before it switches.
- A switch moves no state, so no transition table lists a switch. `S7` is the exception: the switch
  ends the pass there, in the scope the session leaves.
- For `S1`–`S4` the line names the scope, the state the session is still in, and that the work on disk
  is unchanged. Continue the work when the human says to.
  *Why:* switching is the human moving to speak. A turn would get in front of the message they came
  to type, or ask them something they did not ask.
- For `S5`–`S7` the line is the state's ordinary transition message.
- A paused `S2`–`S4` waits for the human instead of resuming on its own.
- `S7` does not offer `human: work on the project`: `S7` offers the switch to the workflow scope
  and a new pass.
- The switch event is the intent to *be* in that scope, not to start work in that scope.
- When a session switches to the session that holds an iteration in the other scope, the iteration's
  scope becomes current there. Nothing else re-orders the scopes.

*See also:* [Harness](./harness.md)

## The scope boundary

- `workflow/` belongs to the workflow scope. The project scope MUST NOT edit it, `S4` included:
  the boundary between the two tracks is what the second scope is for.
- This holds for the edit tools. `S4` and `S8` have free shell access, so the boundary is a rule,
  not a sandbox.

## Records

The file itself is in `artifacts.md`. What a scope adds to the record file:

- An iteration id is per scope and never repeats. The harness derives the id from that scope's
  archive, the plan header and the scope's own record. Gaps are allowed. Every scope numbers from 1.

*See also:* [Workflow](./workflow.md)

*See also:* [Artifacts](./artifacts.md)

*See also:* [Pi plugin](./pi-plugin.md)
