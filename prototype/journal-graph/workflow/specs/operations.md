# Operations

## Repair mode

- When the plugin cannot explain what it sees, the plugin enters repair mode. The conditions: a
  session in
  `S2` or `S3` while that scope's record names another session. An iteration is certain there,
  because `S3` is reachable only with one. Also a record naming `S7`, `S8` or `IDLE`. Also an
  `archive/PLAN-<id>.md` that already exists when a plan would move there, or a failing plan move or
  template write. The plugin guesses around none of these conditions.
- A *missing* record is not a bug (see A lost iteration record file).
- **`/workflow repair`** is the entry the human controls, and the only one that needs no
  condition. The human wants repair mode precisely when the plugin does not notice that something is wrong.
  The mode is the same, with the same `S8` permissions, no record written and the same exit; only
  the reason differs.
- Rather than guess, the plugin enters repair mode in the session that sees the
  inconsistency. That session is locked to `S8`, the plugin suspends record writing, and every
  state-changing slash command is rejected. Other sessions are not told and keep running. Repair
  mode is memory-only; a project-wide lock would need a durable marker that could lock everyone
  out.
- Repair mode is per session, not per scope. The plugin judges repair mode on whatever the session holds
  in either scope, and leaves both scopes' recorded states untouched. After the restart the session
  resumes in the scope that is current, in the state each scope holds.
- The mode exists only in the running pi process. Restarting clears repair mode, which makes a fix take
  effect. If the inconsistency survives, the mode returns. The notification prints the record file's
  path: delete that file, or use `/workflow disable`, which works from repair mode. Repair mode
  never deletes the record. *Why:* the record is the evidence of the bug.

## A lost iteration record file

- In `S2` and `S3` the state proves the iteration, so the plugin re-creates the record with the next
  id and nothing on disk moves.
- In `S1` nothing proves the iteration. A record there is a paused iteration, lost the same way.
  The plugin says so once, at the moment the plugin notices the loss. The next `/proceed` starts a
  new iteration, and the plan stays unmarked until that one archives it.
- In `S4`–`S6` nothing distinguishes the two cases either: a session with no record there is a
  quick pass. Nothing tells such a session from a session whose record disappears. The iteration
  is gone. The session continues as a quick pass, told once at the moment the plugin notices the
  loss. From then on `S4` → `S3` is refused, `S7` marks nothing, and the plan stays unmarked until
  the next iteration archives it.
- Losing one scope's record says nothing about the other. This is the only way an iteration
  disappears without a trace, and the reason nothing else creates a record. Every other record has
  an iteration behind it.

## Headless modes

- `print` (`-p`) and `json` cannot show a dialog, so the workflow is off there: no state
  section, no tools, no iteration record. The workflow is off: exactly as if the plugin were not installed. The plugin
  adds one line on stderr, once per process. This is session-wide, not per scope.
- `PI_WORKFLOW=1` turns the workflow on for that invocation. The gates that need a keypress still
  cannot be passed. `rpc` has dialogs, so the workflow governs there as usual.
- Being off means inert, not skipped: a headless run neither starts nor ends an iteration.

## Turning it off

- `/workflow disable` is the kill switch. The machine stops governing this session immediately, for
  both scopes: normal tools restored and badge cleared. The switch does nothing else. Both `PLAN.md`
  files, the record files and the session's states are left exactly as they are. `/workflow enable`
  and a restart therefore both return the session to the scope that is current. Each scope also
  returns to the state that scope holds.
- Resilience comes from abstaining from the switch, and from repair mode catching what the plugin
  cannot explain. It does not come from a safer way of turning the workflow off. The plugin never
  disables itself.
- The switch affects only the session where the human types the switch. Nothing about the switch is persisted: `/reload` or a
  restart brings the workflow back, and removing `.pi/settings.json` turns it off for good.
- While the workflow is disabled, `/workflow enable` is the only slash command that acts; the rest
  are answered with an error. `/workflow` with no argument says that the workflow is disabled, and
  `workflow_state` reports the scope and the state it would resume in.
- `/workflow improve` is the opposite escape: the switch moves the session to the workflow scope
  from
  wherever it is. The switch aborts any running turn and starts none. A session stuck in `S3`, or blocked
  in `S1`, can always go and work on the plugin.

## Running the plugin

`.pi/settings.json` lists `../workflow`, which resolves through `workflow/package.json`, so every
interactive session started in the project folder is governed, in both scopes. pi asks for project
trust the first time.

- **Code changes** need `/reload` or a restart, and the badge appears once the workflow is enabled.
  A reload resumes the state from the session record and the iteration records, so it costs a turn,
  not an iteration. The session record is one file per session, holding the state of every scope
  that session owns.
- **The iteration record files** can be deleted. That clears ownership in that scope without
  touching any session, and forgets the iteration id (see A lost iteration record file). The repair
  notification prints the path, which is the moment the human needs the path.
- **Request trace**: the trace exists so that a lost provider cache can be attributed afterwards,
  and the plugin never reads the trace back. One file per project, one line per model request. Delete the trace whenever the human likes, and
  `node workflow/tools/cache-report.mjs <session-dir>` prints the cache losses it can see.
- **One host warning is muted**: pi scans ancestor directories for `AGENTS.md`, and macOS denies
  access to `/Users/heartlabs/dev/prompt-yourself/AGENTS.md`. pi logs that warning with
  `console.error` while the TUI is live, which wipes the footer. `src/quiet.ts` drops exactly that
  message for files outside this project. Granting the terminal access to the parent folder, or
  removing its `AGENTS.md`, would make the hack unnecessary.
- **Gaps**: [`TODO.md`](../TODO.md) lists what the spec describes and the code does not do yet.
  **Tests**: `cd workflow && npm run check` runs the typecheck plus the tests. The tests cover the
  transition table, permissions, transition messages, iteration records, artifacts, scopes and the handlers.

## Manual checks

Some behaviour only shows in a TUI. When a change touches the badge, the dialogs, the iteration
records, the scope machinery, the tools or the shortcut, suggest manual checks to the human.
