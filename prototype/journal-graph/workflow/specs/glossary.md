# Glossary

One row per term. The middle column identifies what the term names; the last column links the file
that states what that thing must do. [`spec.md`](./spec.md) rules 3–5 govern this file.

| Term | Definition | Rules in |
|---|---|---|
| about section | A markdown section providing meta-information about a spec file. | [`spec.md`](./spec.md) rule 25 |
| agent | An AI agent; pronoun: `it`. | [`workflow.md`](./workflow.md) |
| archive | The folder that stores context from past iterations of a scope. | [`artifacts.md`](./artifacts.md) |
| artifact | A file maintained by the workflow or the pi-plugin. | [`artifacts.md`](./artifacts.md) |
| badge | UI element showing the current state to the human. | [`pi-plugin.md`](./pi-plugin.md) |
| blocked session | A session that wants to start an iteration while another session still owns one. | [`workflow.md`](./workflow.md) |
| context section | A markdown section providing outside context for a spec file. | [`spec.md`](./spec.md) rule 24 |
| event | The input for the workflow state machine to trigger state transitions. | [`workflow.md`](./workflow.md) |
| gate | A decision point between two states that guards a state transition. | [`workflow.md`](./workflow.md) |
| harness | The agent harness that enforces the workflow and controls the AI agent. | [`harness.md`](./harness.md) |
| human | The user of the workflow and harness; pronoun: `they`. | [`workflow.md`](./workflow.md) |
| iteration | A run of work from specification to either completion or abandonment. | [`workflow.md`](./workflow.md) |
| iteration record | The record used as a persistent synchronization mechanism for iterations between harness instances and sessions. | [`harness.md`](./harness.md) |
| non-requirement section | A section in a requirement spec file that contains no requirements by itself but rather useful context. | [`spec.md`](./spec.md) rule 8 |
| notification | A UI message the harness shows the human, invisible for the agent. | [`harness.md`](./harness.md) |
| plan | Agent written document outlining scope and details of an iteration's implementation tasks. | [`workflow.md`](./workflow.md) |
| pointer line | Standardized line in a spec to reference another spec document. | [`spec.md`](./spec.md) rule 10 |
| quick pass | A run of work without its own iteration. | [`workflow.md`](./workflow.md) |
| reference file | Spec file that holds no requirement in itself but serves as a reference to the reader. | [`spec.md`](./spec.md) rule 2 |
| repair mode | Special harness mode to assist in repairing itself. | [`harness.md`](./harness.md) |
| requirement file | Spec file that contains requirements. | [`spec.md`](./spec.md) rule 2 |
| requirement section | Section in a requirement file that contains requirements, as opposed to a non-requirement section. | [`spec.md`](./spec.md) rule 8 |
| scope | Files and artifacts of the project an iteration works on. | [`workflow.md`](./workflow.md) |
| scope root | The root directory of a scope. | [`workflow.md`](./workflow.md) |
| scope switch | The move of one session to the other scope. | [`workflow.md`](./workflow.md) |
| session | One pi conversation, identified by pi's session id. | [`pi-plugin.md`](./pi-plugin.md) |
| session record | The harness's entry in the session store: one state per scope, and the scope that is current. TODO: that is pi-plugin not harness?| [`harness.md`](./harness.md) |
| slash command | Text the human types that begins with `/`, handled by the plugin and never reaching the model. TODO: pi uses just "command" here - should we use that one as well?| [`pi-plugin.md`](./pi-plugin.md) |
| spec | A document in the spec set. | [`spec.md`](./spec.md) |
| spec set | The specs of one project, containing requirements and context. | [`spec.md`](./spec.md) |
| spike iteration | An iteration with the purpose of gaining information to help making a decision, not creating or maintaining a feature. | [`spike-iterations.md`](./spike-iterations.md) |
| state | One of the positions of the workflow's state machine. | [`workflow.md`](./workflow.md) |
| state section | The part of the model context that keeps the agent aware of the current state and scope and how to act within them. | [`harness.md`](./harness.md) |
| transition message | The one line an accepted event writes to announce the new state. | [`harness.md`](./harness.md) |
| turn | One run of the agent, from the user message that starts the turn to the last output of the turn. | — |
| why-line | One line labeled `*Why:*`, giving context about the requirement above it. | [`spec.md`](./spec.md) rule 23 |
| workflow | The machine of states, gates and scopes that governs one project. | [`workflow.md`](./workflow.md) |