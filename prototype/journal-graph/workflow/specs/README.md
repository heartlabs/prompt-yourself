# The workflow plugin: specifications

The plugin in `../src` implements the workflow an agent follows in this repository. This
folder holds the complete spec for the plugin.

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
| `workflow.md` | What each state allows, who owns it and where it leads; the shared conventions; iterations and sessions. |
| `plugin.md` | What the plugin does around the machine: the iteration record, the section injected into the model context, the gated shell, the badge, repair mode, a lost record, headless modes, turning it off. |
| `commands.md` | The slash command set, the dialogs, the key, and what a state change writes into the transcript. |
| `artifacts.md` | Every file on disk: the specs folder, `PLAN.md`, the archive, the template, the records, the request trace. |
| `workflow-scopes.md` | The scope model. |
| `spike-iterations.md` | The spike pattern. |

## Reachability

Every file in `specs/` is reachable from this file by following relative links, however many
hops. A link from `workflow.md` counts as much as a link from the table above, so this folder can
be entered wherever the question is.

The rule that keeps it so is [`spec.md`](./spec.md) rule 1.
