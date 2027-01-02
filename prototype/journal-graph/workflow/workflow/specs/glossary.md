# Glossary

The [spec of specs](../../spec-of-specs/specs/spec.md) explains how to read and maintain a glossary.

## Borrowed terms

- From the [spec of specs](../../spec-of-specs/specs/glossary.md): keyword, requirement, rule, spec,
  spec of specs, spec set, system.

## Terms

| Term | Definition | Rules in |
|---|---|---|
| action | A named effect a row of the transition table runs, such as `start iteration`. | [`workflow.md`](./workflow.md) |
| `Active` | The superstate of the states `S2` to `S6`, including `S4Q`. | [`workflow.md`](./workflow.md) |
| agent | An AI agent; pronoun: `it`. | [`workflow.md`](./workflow.md) |
| archive | The folder that stores context from past iterations of a scope. | [`artifacts.md`](./artifacts.md) |
| artifact | A file maintained by the workflow or the harness. | [`artifacts.md`](./artifacts.md) |
| background work | A command or a subagent that the harness runs for the agent beside the turn. | [`workflow.md`](./workflow.md) |
| badge | UI element showing the current state to the human. | [`interface.md`](./interface.md) |
| blocked session | A session that cannot start an iteration in a scope, because another session works on one there. | [`workflow.md`](./workflow.md) |
| Claude plugin | The Claude Code implementation of the harness. | [`claude-plugin.md`](./claude-plugin.md) |
| event | An input the workflow responds to, from the human, the agent or the harness. | [`workflow.md`](./workflow.md) |
| gate | A checkpoint between two states, with the criteria a step needs. | [`workflow.md`](./workflow.md) |
| guard | The part of a gate the harness checks by itself. | [`workflow.md`](./workflow.md) |
| harness | The agent harness that enforces the workflow and controls the AI agent. | [`harness.md`](./harness.md) |
| human | The person the workflow and harness serve; pronoun: `they`. | [`workflow.md`](./workflow.md) |
| iteration | A run of work from specification to either completion or abandonment. | [`workflow.md`](./workflow.md) |
| model context | Everything the harness sends to the model for one model request. | [`harness.md`](./harness.md) |
| notification | A UI message the harness shows the human, invisible for the agent. | [`harness.md`](./harness.md) |
| pi plugin | The pi implementation of the harness. | [`pi-plugin.md`](./pi-plugin.md) |
| plan | Agent-written document outlining the extent and details of an iteration's implementation tasks. | [`workflow.md`](./workflow.md) |
| private detail | Information about a person, an account or the human's machine, or a quote from the human's data. | [`workflow.md`](./workflow.md) |
| quality check | A verifiable criterion the plan names. | [`workflow.md`](./workflow.md) |
| quick pass | A small change done without a plan or spec change of its own. | [`workflow.md`](./workflow.md) |
| repair mode | A session mode that assists the human in getting the workflow working again, by fixing its implementation or its stored data. | [`harness.md`](./harness.md) |
| scope | One of the two tracks a project is maintained in, `project` or `workflow`, each with its own root and spec sets. | [`workflow.md`](./workflow.md) |
| scope root | The root directory of a scope. | [`workflow.md`](./workflow.md) |
| scope switch | The switch of one session to the other scope. | [`harness.md`](./harness.md) |
| session | One harness conversation. | [`harness.md`](./harness.md) |
| session event | An event that acts on the session and moves no scope's state. | [`harness.md`](./harness.md) |
| slash command | Text the human types, beginning with `/`, that the harness handles directly bypassing the agent. | [`interface.md`](./interface.md) |
| spike brief | The file that states what the human expects to learn from a spike iteration. | [`spike-iterations.md`](./spike-iterations.md) |
| spike iteration | An iteration with the purpose of gaining information to help make a decision, not creating or maintaining a feature. | [`spike-iterations.md`](./spike-iterations.md) |
| state | One of the positions of the workflow's state machine. | [`workflow.md`](./workflow.md) |
| state section | The part of the model context that keeps the agent aware of the current state and scope and how to act within them. | [`harness.md`](./harness.md) |
| subagent | An agent that another agent starts inside the same session. | [`claude-plugin.md`](./claude-plugin.md) |
| transcript | The record of a session's messages that the human sees. | [`harness.md`](./harness.md) |
| transition | A move of a scope's state along a row of the transition table. | [`workflow.md`](./workflow.md) |
| transition message | The one-line announcement of an accepted event. | [`harness.md`](./harness.md) |
| transition table | The table in `workflow.md` of the events that move a scope's state. | [`workflow.md`](./workflow.md) |
| turn | One run of the agent, from the message or event that starts the turn to the last output of the turn. | [`harness.md`](./harness.md) |
| workflow | The machine of states, gates and scopes that governs one project. | [`workflow.md`](./workflow.md) |
