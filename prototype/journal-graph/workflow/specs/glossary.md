# Glossary

One row per term. The middle column identifies what the term names; the last column links the file
that states what that thing must do. [`spec.md`](./spec.md) rules 3–5 govern this file.

| Term | Definition | Rules in |
|---|---|---|
| about section | A markdown section providing meta-information about a spec. | [`spec.md`](./spec.md) rule 26 |
| agent | An AI agent; pronoun: `it`. | [`workflow.md`](./workflow.md) |
| archive | The folder that stores context from past iterations of a scope. | [`artifacts.md`](./artifacts.md) |
| artifact | A file maintained by the workflow or the pi-plugin. | [`artifacts.md`](./artifacts.md) |
| badge | UI element showing the current state to the human. | [`pi-plugin.md`](./pi-plugin.md) |
| blocked session | A session in `S1` of a scope whose open iteration another session owns. | [`workflow.md`](./workflow.md) |
| context section | A markdown section providing outside context for a spec. | [`spec.md`](./spec.md) rule 25 |
| defect | A violation of a rule of the spec of specs, or a contradiction, found in a spec. | [`spec.md`](./spec.md) |
| event | The input for the workflow state machine to trigger state transitions. | [`workflow.md`](./workflow.md) |
| gate | A decision point that guards one or more state transitions. | [`workflow.md`](./workflow.md) |
| harness | The agent harness that enforces the workflow and controls the AI agent. | [`harness.md`](./harness.md) |
| human | The person the workflow and harness serve; pronoun: `they`. | [`workflow.md`](./workflow.md) |
| iteration | A run of work from specification to either completion or abandonment. | [`workflow.md`](./workflow.md) |
| keyword | One of `MUST`, `MUST NOT`, `SHOULD`, `SHOULD NOT` and `MAY`, written in capitals. | [`spec.md`](./spec.md) |
| load-bearing term | A term whose meaning a requirement depends on. | [`spec.md`](./spec.md) rule 3 |
| non-requirement section | A section in a requirement file that contains no requirements by itself but rather useful context. | [`spec.md`](./spec.md) rule 8 |
| notification | A UI message the harness shows the human, invisible for the agent. | [`harness.md`](./harness.md) |
| open iteration | An iteration that has started and not yet ended. | [`workflow.md`](./workflow.md) |
| paused iteration | An open iteration that its owning session has left by a scope switch. | [`workflow.md`](./workflow.md) |
| plan | Agent-written document outlining scope and details of an iteration's implementation tasks. | [`workflow.md`](./workflow.md) |
| pointer line | Standardized line in a spec to reference another spec. | [`spec.md`](./spec.md) rule 10 |
| quality check | A verifiable criterion the plan names, which the change passes before `S6`. | [`workflow.md`](./workflow.md) |
| quick pass | A run of work from `human: quick pass` to the session's next `S1`, holding no plan. | [`workflow.md`](./workflow.md) |
| reference file | Spec that holds no requirement in itself but serves as a reference to the reader. | [`spec.md`](./spec.md) rule 2 |
| repair mode | A harness mode that assists the human in repairing the workflow implementation. | [`harness.md`](./harness.md) |
| requirement file | Spec that contains requirements. | [`spec.md`](./spec.md) rule 2 |
| requirement | A binding statement in a requirement section. | [`spec.md`](./spec.md) rule 8 |
| requirement section | Section in a requirement file that contains requirements, as opposed to a non-requirement section. | [`spec.md`](./spec.md) rule 8 |
| rule | A requirement. The spec of specs numbers its rules so that a spec can cite them. | [`spec.md`](./spec.md) |
| scope | Files and artifacts of the project an iteration works on. | [`workflow.md`](./workflow.md) |
| scope root | The root directory of a scope. | [`workflow.md`](./workflow.md) |
| scope switch | The move of one session to the other scope. | [`workflow.md`](./workflow.md) |
| session | One harness conversation. | [`harness.md`](./harness.md) |
| slash command | Text the human types, beginning with `/`, that the plugin handles directly bypassing the agent. | [`pi-plugin.md`](./pi-plugin.md) |
| spec | A document in the spec set. | [`spec.md`](./spec.md) |
| spec set | The specs of one project, containing requirements and context. | [`spec.md`](./spec.md) |
| spike iteration | An iteration with the purpose of gaining information to help make a decision, not creating or maintaining a feature. | [`spike-iterations.md`](./spike-iterations.md) |
| state | One of the positions of the workflow's state machine. | [`workflow.md`](./workflow.md) |
| state section | The part of the model context that keeps the agent aware of the current state and scope and how to act within them. | [`harness.md`](./harness.md) |
| transition message | The one line an accepted event writes to announce the new state. | [`harness.md`](./harness.md) |
| turn | One run of the agent, from the human's message that starts the turn to the last output of the turn. | — |
| why-line | One line labelled `*Why:*`, giving context about the requirement above it. | [`spec.md`](./spec.md) rule 24 |
| workflow | The machine of states, gates and scopes that governs one project. | [`workflow.md`](./workflow.md) |