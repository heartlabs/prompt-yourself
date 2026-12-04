# Glossary

The terms of this spec set, and nothing else. The rules about them are [`spec.md`](./spec.md)
rules 3–5.

- **about section** — A section under a heading reading `About`, at any level. It says how to read
  the file or the section it sits in, and states no requirement. It does not describe the subject
  ([`spec.md`](./spec.md) rule 25).
- **archive** — The folder that holds one finished plan per iteration, at `archive/PLAN-<id>.md`
  under the scope root.
- **artifact** — A file the project owns under a scope root, or one the system keeps for it
  outside the repository. The inventory lists them.
- **badge** — The right-aligned text on the editor's bottom border that shows the current state.
- **blocked session** — A session that stays in `S1` because another session owns that scope's
  open iteration.
- **context section** — A section under a heading reading `Context`, at any level, holding what the
  reader needs to know about the subject beyond the rules. No sentence in it states or implies a
  requirement ([`spec.md`](./spec.md) rule 24).
- **gate** — A decision point between two states, named `G0`–`G8`, that is not itself a state.
  Gates are *passed*; that is a verb, and not a noun of this set.
- **handover** — The one line a slash-command-driven state change writes into the transcript, naming
  the new state and what to do there.
- **index** — The reference file a spec set is entered from, saying what the set is for and where
  each part begins. Every other file is reachable from it.
- **inventory** — The reference file that says what the project's artifacts are. For each one it
  gives the place, the count, and how long it lasts.
- **iteration** — One pass through `S2`–`S6` of one scope, numbered from 1 in that scope, and
  held by one session.
- **iteration id** — The number an iteration is given when it starts, never reused inside that
  scope.
- **iteration record** — The per-scope file outside the repository that names the open
  iteration's id, session, state and start.
- **lexicon** — The reference file that defines the terms of a spec set.
- **notice** — A line written into the transcript when a slash command changes state and no turn
  starts.
- **non-requirement section** — A section headed `Context` or `About`, or a `*Why:*` line.
- **pass** — One run of work through the machine, from the state it starts in to the state it
  ends in.
- **plan** — `PLAN.md`, holding the technical steps of the open iteration and nothing else.
- **pointer line** — One line in a requirement file, reading `*See also:* [Title](./file.md)`, that
  states no rule of its own.
- **quality gate** — A check the plan names that a change must pass before it leaves `S4`.
- **quick pass** — A pass that starts no iteration, and keeps the iteration it arrived with.
- **reference file** — A spec file holding reference entries and one `About` section: a set's
  index, lexicon and inventory.
- **repair mode** — The memory-only mode that locks a session to `S8` while the plugin cannot
  explain what it sees.
- **requirement file** — A spec file holding requirements, `Context`, `About` and `Rules` sections,
  `*Why:*` lines: every spec file except the three reference files.
- **requirement section** — Any other section of a requirement file.
- **rules section** — A section under a heading reading `Rules`, holding the requirements of the
  heading above it, one to a line.
- **scope** — A name plus a root directory, and the unit that owns one iteration, one plan and
  one archive.
- **scope root** — The directory a scope's artifacts live under: `.` for the project scope,
  `workflow/` for the workflow scope.
- **scope switch** — The move of one session to the other scope.
- **session** — One pi conversation, identified by pi's session id.
- **session record** — The per-session file holding one state per scope and the scope that is
  current.
- **shell command** — A command the agent runs in the shell.
- **slash command** — Text the human types that begins with `/`, handled by the plugin and never
  reaching the model.
- **spec** — A `.md` file directly inside the scope's `specs/` folder, stating what the human
  expects to be true.
- **spec set** — The specs of one project, taken together, with one file owning each kind of fact.
- **spike iteration** — An iteration whose spec holds expectations and whose plan holds the
  measurements and the answers.
- **state** — One of the nine positions of the machine: `IDLE` and `S1`–`S8`.
- **state section** — The part of the system prompt that states the current state's purpose,
  permissions, guidelines and transitions.
- **status line** — The `> completed <date>` or `> aborted <date>` line an ending writes under
  the plan's heading.
- **tool baseline** — The set of tools a session had before the plugin first governed it, which
  repair mode never replaces.
- **turn** — One run of the agent, from the message that starts it to its last output.
- **why-line** — A one-line `*Why:*` label that follows the rule it explains.
- **workflow** — The machine of states, gates and scopes that governs one project, and the rules
  that machine follows. [`workflow.md`](./workflow.md) states them.
- **workflow switch** — `/workflow disable` and `/workflow enable`, which turn governing off and
  on for one session.
