# Artifacts

## About

The artifacts of one project: what each one is called, where it lives, how many there are, and how
long each one lasts. What writes a file, and when, is in the state that writes it. A scope root also
holds the project's own code; this file lists what the workflow writes and reads.

`<scope>` is the concrete scope folder: the project root for the project scope, `workflow/` for the
workflow scope.

## The scope's files

- **`specs/*.md`** — many files, the scope's spec set.
- **`specs/<topic>-spike.md`** — one file per spike iteration, deleted when the iteration ends.
- **`PLAN.md`** — one file: the plan of the open iteration.
- **`archive/PLAN-<id>.md`** — one file per iteration that wrote a plan, outliving the iteration.
- **`archive/<topic>-spike.md`** — one file per spike spec, outliving the iteration.
- **`spike-scratch/`** — one folder of throwaway code, lasting one iteration.

## The plugin's files

- **`workflow/templates/PLAN.md`** — the empty plan an iteration starts from.

## The records

These live outside the repository, under the agent directory.

- **The iteration record** — `<agent-dir>/workflow/<project-slug>.<scope>.json`, one file per
  scope.
- **The session record** — an entry in pi's session file, one per session.
- **The request trace** — `<agent-dir>/workflow/<project-slug>.requests.jsonl`, one file per
  project.

*See also:* [Workflow](./workflow.md)
*See also:* [Pi plugin](./pi-plugin.md)
*See also:* [Spike iterations](./spike-iterations.md)
