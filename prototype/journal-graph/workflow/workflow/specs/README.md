# The workflow: specifications

The pi plugin in `../src` implements the workflow an agent follows in this repository. This folder
holds the complete spec set for the workflow and its implementations as a pi plugin and as a Claude
Code plugin. How to write a spec is the subject of a spec set of its own, the
[spec of specs](../../spec-of-specs/specs/README.md).

If you are new here, start with the table below.

| file | owns |
| --- | --- |
| [`glossary.md`](./glossary.md) | The terms of the workflow and the harness. |
| [`workflow.md`](./workflow.md) | The state machine — states, the transition table, gates and actions — and the iterations and the two scopes it runs in. |
| [`harness.md`](./harness.md) | The agent harness supporting and enforcing the workflow. |
| [`interface.md`](./interface.md) | How the human and the agent operate the harness: commands, messages and badge. |
| [`pi-plugin.md`](./pi-plugin.md) | Pi specific requirements of the pi plugin harness implementation. |
| [`claude-plugin.md`](./claude-plugin.md) | Claude Code specific requirements of the Claude plugin harness implementation. |
| [`artifacts.md`](./artifacts.md) | The project's artifacts: the name and path of each. |
| [`spike-iterations.md`](./spike-iterations.md) | Spike iterations, and what they add to the normal workflow. |
