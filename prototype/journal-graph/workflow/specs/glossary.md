# Glossary

One row per term. The middle column identifies what the term names; the last column links the file
that states what that thing must do. [`spec.md`](./spec.md) rules 3–5 govern this file.

| Term | Definition | Rules in |
|---|---|---|
| about section | A section under a heading reading `About`, at any level. | [`spec.md`](./spec.md) rule 25 |
| agent | The party that does the work in a session and fires the agent events; the set calls an agent `it`. | [`workflow.md`](./workflow.md) |
| archive | The folder `archive/` under a scope root: one `PLAN-<id>.md` per iteration that wrote a plan, and a copy of each spike spec. | [`artifacts.md`](./artifacts.md) |
| artifact | A file the project owns under a scope root, or one the plugin keeps for it outside the repository. | [`artifacts.md`](./artifacts.md) |
| badge | The right-aligned text on the editor's bottom border, showing the current state. | [`pi-plugin.md`](./pi-plugin.md) |
| blocked session | A session that wants to start an iteration another session owns. | [`workflow-scopes.md`](./workflow-scopes.md) |
| context section | A section under a heading reading `Context`, at any level. | [`spec.md`](./spec.md) rule 24 |
| event | The input one state accepts and turns into a move, written `<actor>: <name>`. | [`workflow.md`](./workflow.md) |
| gate | A decision point between two states, named `G0`–`G8`, that is not itself a state. | [`workflow.md`](./workflow.md) |
| harness | The host that runs the machine: it injects the state, keeps the record, gates the tools and announces a transition. | [`harness.md`](./harness.md) |
| human | The party the workflow serves and that fires the human events; the set calls a human `they`. | [`workflow.md`](./workflow.md) |
| iteration | One pass through `S2`–`S6` of one scope, numbered from 1 in that scope. | [`workflow.md`](./workflow.md) |
| iteration id | The number an iteration is given when the iteration starts, never reused in that scope. | [`workflow.md`](./workflow.md) |
| iteration record | The per-scope file outside the repository, naming the open iteration's id, session, state and start. | [`harness.md`](./harness.md) |
| instrument | The mechanism that fires an event: a slash command, a key, a dialog choice or a tool call. | [`pi-plugin.md`](./pi-plugin.md) |
| non-requirement section | A section headed `Context` or `About`, or a `*Why:*` line. | [`spec.md`](./spec.md) rule 8 |
| notification | A message the harness shows the human only: it enters neither the transcript nor the model context. | [`harness.md`](./harness.md) |
| pass | One run of work through the machine, from the state it starts in to the state it ends in. | — |
| plan | `PLAN.md`, holding the steps of the open iteration. | [`workflow.md`](./workflow.md) |
| pointer line | One line reading `*See also:* [Title](./file.md)` and nothing else. | [`spec.md`](./spec.md) rule 10 |
| quality gate | A check the plan names, for a change to pass before the change leaves `S4`. | [`workflow.md`](./workflow.md) |
| quick pass | A pass that starts no iteration. | [`workflow.md`](./workflow.md) |
| reference file | One of the three spec files that hold no requirement: the set's index, its term list, its artifact list. | [`spec.md`](./spec.md) rule 2 |
| repair mode | The memory-only mode that locks a session to `S8` while the harness cannot explain what the harness sees. | [`harness.md`](./harness.md) |
| requirement file | Every spec file except the three reference files. | [`spec.md`](./spec.md) rule 2 |
| requirement section | Any other section of a requirement file. | [`spec.md`](./spec.md) rule 8 |
| scope | A name plus a root directory. | [`workflow-scopes.md`](./workflow-scopes.md) |
| scope root | The directory a scope's artifacts live under: `.` for the project scope, `workflow/` for the workflow scope. | [`workflow-scopes.md`](./workflow-scopes.md) |
| scope switch | The move of one session to the other scope. | [`workflow-scopes.md`](./workflow-scopes.md) |
| session | One pi conversation, identified by pi's session id. | [`pi-plugin.md`](./pi-plugin.md) |
| session record | The harness's entry in the session store: one state per scope, and the scope that is current. | [`harness.md`](./harness.md) |
| shell command | A command the agent runs in the shell. | [`workflow.md`](./workflow.md) |
| slash command | Text the human types that begins with `/`, handled by the plugin and never reaching the model. | [`pi-plugin.md`](./pi-plugin.md) |
| spec | A `.md` file directly inside a scope's `specs/` folder. | [`spec.md`](./spec.md) |
| spec set | The specs of one project, taken together. | [`spec.md`](./spec.md) |
| spike iteration | An iteration whose spec holds expectations and whose plan holds the measurements and the answers. | [`spike-iterations.md`](./spike-iterations.md) |
| state | One of the eight positions of the machine: `S1`–`S8`. | [`workflow.md`](./workflow.md) |
| state section | The part of the model context that tells the agent the current scope, the current state, what the state allows and which events the state accepts. | [`harness.md`](./harness.md) |
| status line | The `> completed <date>` or `> abandoned <date>` line written under a plan's heading. | [`workflow.md`](./workflow.md) |
| transition message | The one line an accepted event writes when it changes state: it enters the transcript and the model context, and names the new state and what to do there. | [`harness.md`](./harness.md) |
| turn | One run of the agent, from the message that starts the turn to the last output of the turn. | — |
| why-line | A one-line `*Why:*` label, placed after the rule the label explains. | [`spec.md`](./spec.md) rule 23 |
| workflow | The machine of states, gates and scopes that governs one project. | [`workflow.md`](./workflow.md) |
| workflow switch | `/workflow disable` and `/workflow enable`. | [`pi-plugin.md`](./pi-plugin.md) |
