# Glossary

Every load-bearing noun of the spec set is defined here, once, so that a rule can use a term
without explaining it again.

A spec that uses a term in another sense is a defect, fixed in the same edit that finds it. A new
load-bearing term is added here in the same edit that introduces it.

- **archive** — The folder that holds one finished plan per iteration, at `archive/PLAN-<id>.md`
  under the scope root.
- **badge** — The right-aligned text on the editor's bottom border that shows the current state.
- **blocked session** — A session that stays in `S1` because another session owns that scope's
  open iteration.
- **gate** — A decision point between two states, named `G0`–`G8`, that is not itself a state.
- **handover** — The one line a slash-command-driven state change writes into the transcript, naming
  the new state and what to do there.
- **iteration** — One pass through `S2`–`S6` of one scope, numbered from 1 in that scope, and
  held by one session.
- **iteration id** — The number an iteration is given when it starts, never reused inside that
  scope.
- **iteration record** — The per-scope file outside the repository that names the open
  iteration's id, session, state and start.
- **notice** — A line written into the transcript when a slash command changes state and no turn
  starts.
- **pass** — One run of work through the machine, from the state it starts in to the state it
  ends in.
- **plan** — `PLAN.md`, holding the technical steps of the open iteration and nothing else.
- **quick pass** — A pass with no iteration record.
- **repair mode** — The memory-only mode that locks a session to `S8` while the plugin cannot
  explain what it sees.
- **scope** — A name plus a root directory, and the unit that owns one iteration, one plan and
  one archive.
- **scope root** — The directory a scope's artifacts live under: `.` for the project scope,
  `workflow/` for the workflow scope.
- **scope switch** — The move of one session to the other scope, which starts no turn.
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
- **status line** — The `> completed <date>` or `> aborted <date>` line an ending writes under
  the plan's heading.
- **tool baseline** — The set of tools a session had before the plugin first governed it, which
  repair mode never replaces.
- **workflow switch** — `/workflow disable` and `/workflow enable`, which turn governing off and
  on for one session.
