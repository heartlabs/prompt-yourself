# Artifacts

## About

The artifacts of one project: what each one is called, where it lives, how many there are, and how
long each one lasts. What writes a file, and when, is in the state that writes it. A scope root also
holds the project's own code; this file lists what the workflow writes and reads.

`<scope>` is the concrete scope folder: the project root for the project scope, `workflow/` for the
workflow scope.

## The scope's files

- **`specs/*.md`** — many files, the scope's spec set.
- **`specs/<topic>-spike.md`** — the spec of a spike iteration: one file, until the iteration ends.
- **`PLAN.md`** — one file: the plan of the open iteration.
- **`archive/PLAN-<id>.md`** — one file per iteration that wrote a plan, outliving the iteration.
- **`archive/<topic>-spike.md`** — the same spec file, after the iteration ends, outliving it.
- **`spike-scratch/`** — one folder of throwaway code, lasting one iteration.
- **`spike-scratch/.gitignore`** — one file, ignoring the folder's contents.

## The plugin's files

- **`workflow/templates/PLAN.md`** — the empty plan an iteration starts from.

## Where the state lives

These live outside the repository, under the agent directory.

- **`<agent-dir>/workflow/<project-slug>.<scope>.json`** — the open iteration of a scope, one file
  per scope.
- **pi's session file** — one entry per session, holding the session's state and its current scope.
- **`<agent-dir>/workflow/<project-slug>.requests.jsonl`** — the request trace, one file per
  project.

*See also:* [Workflow](./workflow.md)

*See also:* [Pi plugin](./pi-plugin.md)

*See also:* [Spike iterations](./spike-iterations.md)
