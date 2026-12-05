# The workflow plugin: specifications

The plugin in `../src` implements the workflow an agent follows in this repository. This folder
holds the complete spec for the plugin, in three layers: the machine, what a host must provide to run
the machine, and what the pi implementation does with it.

If you are new here, start with the table below.

| file | why start here |
| --- | --- |
| [`spec.md`](./spec.md) | The rules every other file follows. |
| [`glossary.md`](./glossary.md) | What the words mean. |
| [`workflow.md`](./workflow.md) | What the machine does. |

The table names the files to start with, not every file in the folder.

## Where each fact lives

| file | owns |
| --- | --- |
| `spec.md` | How to write a spec: keywords, style, checks. |
| `glossary.md` | The definition of every load-bearing word. |
| `workflow.md` | The machine: which states exist, what each state is for and allows, the events, the gates, and where each state leads. Names no instrument. |
| `harness.md` | What a host must provide to run the machine: the record, the injected state, the tools, the write gate, the transition message, notifications, repair mode. Names no host. |
| `pi-plugin.md` | The pi implementation: the slash commands and the key, the dialogs, the message types, the tools pi provides, the badge, the modes, the switch. |
| `artifacts.md` | Every file on disk: the specs folder, `PLAN.md`, the archive, the template, the records, the request trace. |
| `workflow-scopes.md` | The scope model. |
| `spike-iterations.md` | The spike pattern. |

Where a sentence belongs is decided by one question, asked in this order: does the sentence need a
host at all; does the sentence still hold with the host's name removed; does the sentence need the
host's nouns.

## Reachability

Every file in `specs/` is reachable from this file by following relative links, however many
hops. A link from `workflow.md` counts as much as a link from the table above, so this folder can
be entered wherever the question is.

The rule that keeps it so is [`spec.md`](./spec.md) rule 1.
