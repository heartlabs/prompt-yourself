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

Every kind of fact has exactly one owning file. A fact in two files is a defect.

| file | owns |
| --- | --- |
| `spec.md` | How to write a spec: keywords, style, checks. |
| `glossary.md` | The definition of every load-bearing word. |
| `workflow.md` | What each state allows, who owns it and where it leads; the shared conventions; iterations and sessions. |
| `commands.md` | The slash command set, the dialogs, the key, and what a state change writes into the transcript. |
| `artifacts.md` | Every file on disk: the specs folder, `PLAN.md`, the archive, the template, the records, the request trace. |
| `operations.md` | Recovery and switches: repair mode, a lost record, headless modes, disabling, running the plugin, manual checks. |
| `workflow-scopes.md` | The scope model. |
| `spike-iterations.md` | The spike pattern. |

## Reachability

Every file in `specs/` is reachable from this file by following relative links, however many
hops. A link from `workflow.md` counts as much as one from the table above. A link target that
does not exist is a defect.
