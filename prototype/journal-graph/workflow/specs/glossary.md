# Glossary

One row per term. The middle column identifies what the term names; the last column links the file
that states what that thing must do. [`spec.md`](./spec.md) rules 3–5 govern this file.

| Term | Definition | Rules in |
|---|---|---|
| about section | A section under a heading reading `About`, at any level. | [`spec.md`](./spec.md) rule 25 |
| archive | The folder `archive/` under a scope root: one `PLAN-<id>.md` per iteration that wrote a plan, and a copy of each spike spec. | [`artifacts.md`](./artifacts.md) |
| artifact | A file the project owns under a scope root, or one the plugin keeps for it outside the repository. | [`artifacts.md`](./artifacts.md) |
| badge | The right-aligned text on the editor's bottom border, showing the current state. | [`workflow.md`](./workflow.md) |
| blocked session | A session that wants to start an iteration another session owns. | [`workflow-scopes.md`](./workflow-scopes.md) |
| context section | A section under a heading reading `Context`, at any level. | [`spec.md`](./spec.md) rule 24 |
| event | The input one state accepts and turns into a move, written `<actor>: <name>`. | [`workflow.md`](./workflow.md) |
| gate | A decision point between two states, named `G0`–`G8`, that is not itself a state. | [`workflow.md`](./workflow.md) |
| iteration | One pass through `S2`–`S6` of one scope, numbered from 1 in that scope. | [`workflow.md`](./workflow.md) |
| iteration id | The number an iteration is given when the iteration starts, never reused in that scope. | [`workflow.md`](./workflow.md) |
| iteration record | The per-scope file outside the repository, naming the open iteration's id, session, state and start. | [`workflow.md`](./workflow.md) |
| non-requirement section | A section headed `Context` or `About`, or a `*Why:*` line. | [`spec.md`](./spec.md) rule 8 |
| notification | A message the plugin shows the human only: it enters neither the transcript nor the model context. | [`plugin.md`](./plugin.md) |
| pass | One run of work through the machine, from the state it starts in to the state it ends in. | — |
| plan | `PLAN.md`, holding the steps of the open iteration. | [`workflow.md`](./workflow.md) |
| pointer line | One line reading `*See also:* [Title](./file.md)` and nothing else. | [`spec.md`](./spec.md) rule 10 |
| quality gate | A check the plan names, for a change to pass before the change leaves `S4`. | [`workflow.md`](./workflow.md) |
| quick pass | A pass that starts no iteration. | [`workflow.md`](./workflow.md) |
| reference file | One of the three spec files that hold no requirement: the set's index, its term list, its artifact list. | [`spec.md`](./spec.md) rule 2 |
| repair mode | The memory-only mode that locks a session to `S8` while the plugin cannot explain what the plugin sees. | [`plugin.md`](./plugin.md) |
| requirement file | Every spec file except the three reference files. | [`spec.md`](./spec.md) rule 2 |
| requirement section | Any other section of a requirement file. | [`spec.md`](./spec.md) rule 8 |
| scope | A name plus a root directory. | [`workflow-scopes.md`](./workflow-scopes.md) |
| scope root | The directory a scope's artifacts live under: `.` for the project scope, `workflow/` for the workflow scope. | [`workflow-scopes.md`](./workflow-scopes.md) |
| scope switch | The move of one session to the other scope. | [`workflow-scopes.md`](./workflow-scopes.md) |
| session | One pi conversation, identified by pi's session id. | [`plugin.md`](./plugin.md) |
| session record | The plugin's entry in pi's session file: one state per scope, and the scope that is current. | [`plugin.md`](./plugin.md) |
| shell command | A command the agent runs in the shell. | [`workflow.md`](./workflow.md) |
| slash command | Text the human types that begins with `/`, handled by the plugin and never reaching the model. | [`plugin.md`](./plugin.md) |
| spec | A `.md` file directly inside a scope's `specs/` folder. | [`spec.md`](./spec.md) |
| spec set | The specs of one project, taken together. | [`spec.md`](./spec.md) |
| spike iteration | An iteration whose spec holds expectations and whose plan holds the measurements and the answers. | [`spike-iterations.md`](./spike-iterations.md) |
| state | One of the eight positions of the machine: `S1`–`S8`. | [`workflow.md`](./workflow.md) |
| state section | The part of the model context that states the current state, its permissions, its guidelines and its transitions. | [`workflow.md`](./workflow.md) |
| status line | The `> completed <date>` or `> abandoned <date>` line written under a plan's heading. | [`workflow.md`](./workflow.md) |
| transition message | A message the plugin injects into the session when a slash command changes state: it enters the transcript and the model context, and names the new state and what to do there. | [`plugin.md`](./plugin.md) |
| turn | One run of the agent, from the message that starts the turn to the last output of the turn. | — |
| why-line | A one-line `*Why:*` label, placed after the rule the label explains. | [`spec.md`](./spec.md) rule 23 |
| workflow | The machine of states, gates and scopes that governs one project. | [`workflow.md`](./workflow.md) |
| workflow switch | `/workflow disable` and `/workflow enable`. | [`plugin.md`](./plugin.md) |
