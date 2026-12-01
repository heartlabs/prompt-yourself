# Workflow — two scopes

The workflow runs in one of two scopes, fixed in the plugin and not configurable. A **scope** is a
name plus a root directory. A scope is the unit of the workflow: it owns its iteration numbering,
its open iteration, its specs, plan, archive, blocking and quick passes. The human develops the
plugin in the workflow scope, so the workflow governs the work on the plugin. Both happen in the
same pi session as the prototype.

The machine itself — states, gates, coordination, UX — is in [`workflow.md`](./workflow.md). This
file is what a scope adds or changes.

## Scope

| scope | root | specs | plan | archive |
| --- | --- | --- | --- | --- |
| `project` | `.` | `specs/` | `PLAN.md` | `archive/` |
| `workflow` | `workflow/` | `workflow/specs/` | `workflow/PLAN.md` | `workflow/archive/` |

- Every artifact path of a state is relative to the current scope's root. This is the only thing a
  scope changes about the state machine.
- Nothing is shared between the two except the plugin and the session.
- One plugin instance, one pi process. The working directory stays the project root. The workflow
  scope is a virtual root inside the project root, not a second pi session and not a second
  extension. Switching scopes restarts and reloads nothing.

## What a scope owns

- **One iteration at a time** — one record, one id, one plan, one ending. A session MAY hold an open
  iteration in each scope at the same time. `S4` in the project scope beside `S3` in the workflow
  scope is a legal pair.
- **Blocking** — a session is blocked only in `S1`, and only in the scope whose iteration another
  session holds. The other scope stays free, and the notice names the scope (see
  [A blocked session](./workflow.md)).

## Switching

One current scope per session; the other is frozen, not ended.

- **`/workflow improve`** switches to the workflow scope and resumes the scope exactly where the
  scope stopped, `IDLE` included. The switch is a noop with a warning when the session is already in
  the workflow scope. The slash command is the intent to *be* in the workflow scope, not to start
  work in the workflow scope. The human's next message is the go, which is what entering an `IDLE`
  scope always means.
- **`/workflow project`** switches back and resumes the project scope as the scope stands, `IDLE`
  included. The switch is a noop with a warning when the session is already in the project scope.
- The two slash commands are one switch in both directions: only the scope that the slash command
  names differs. `S7`'s selector reaches the workflow scope through `/workflow improve`. No switch
  moves a scope's state, turns `IDLE` into `S1`, or resets a paused state.
- Because the plugin built the prompt in flight for the other scope, a switch aborts a running turn
  first.
- A switch starts no turn, in any state. The switch writes one line and stops. What that line says
  per state, and why a turn would be wrong: [Handover](./commands.md).
- **`/proceed s`** targets the holder of the *current* scope's iteration. If the session that the
  slash command switches to sits in the other scope, the switch also makes the iteration's scope
  current in that session. The switch announces this with a notice. Nothing else re-orders the
  scopes.

## The scope boundary

- `workflow/` belongs to the workflow scope. The project scope MUST NOT edit it, `S4` included:
  the boundary between the two tracks is what the second scope is for.
- This holds for the edit tools. `S4` and `S8` have free shell access, so the boundary is a rule,
  not a sandbox.

## Records

The file itself is [`artifacts.md`](./artifacts.md). What a scope adds to the record file:

- `closed` tombstones live in the record file of the scope whose `S6` dialog did the closing.
  Closing a session backstage resets that session in that scope only, with a notice naming the
  scope. The other scope keeps running.
- An iteration id is per scope and never repeats. The plugin derives the id from that scope's
  archive, the plan header and the scope's own record. Gaps are allowed. Every scope numbers from 1.

## Pi UX

- The badge shows the current scope's state. The workflow scope is marked in words:
  `S3 (PLAN · WORKFLOW)`, and a quick pass there reads `S4 (IMPLEMENT · WORKFLOW · NO ITERATION)`.
  The project scope stays unmarked: it is the default, and the marker exists to stop you editing the
  wrong tree.
- `S8 (REPAIR)` carries no scope marker: repair is session-wide and edits `workflow/` regardless of
  scope.
- A blocked session shows colour, and its notice names the scope.
