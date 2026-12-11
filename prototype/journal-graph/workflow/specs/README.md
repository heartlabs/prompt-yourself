# The workflow plugin: specifications

The plugin in `../src` implements the workflow an agent follows in this repository. This folder
holds the complete spec for the workflow and its implementation as a pi plugin.

If you are new here, start with the table below.

| file | owns |
| --- | --- |
| [`spec.md`](./spec.md) | How to write a spec: keywords, style, checks. |
| [`glossary.md`](./glossary.md) | The definition of every load-bearing word. |
| [`workflow.md`](./workflow.md) | The state machine — states, events, gates and where each state leads — and the iterations and the two scopes it runs in. |
| [`harness.md`](./harness.md) | The agent harness supporting and enforcing the workflow. |
| [`pi-plugin.md`](./pi-plugin.md) | Pi specific reqiurements of the pi plugin harness implementation. |
| [`artifacts.md`](./artifacts.md) | The project's artifacts: name, path, count and lifetime of each. |
| [`spike-iterations.md`](./spike-iterations.md) | Spike iterations, and what they add to the normal workflow. |
