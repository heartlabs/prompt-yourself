# Artifacts

## About

The artifacts of one project: what each one is called, where it lives, how many there are, and how
long each one lasts. What writes a file, and when, is in the state that writes it.

A scope root holds three entries, and `<scope>` is the concrete scope folder: the project root for
the project scope, `workflow/` for the workflow scope.

    <scope>/
      specs/*.md
      PLAN.md
      archive/PLAN-<id>.md

## The scope's files

- **`specs/*.md`** — many files, the scope's spec set.
- **`PLAN.md`** — one file: the plan of the open iteration, lasting one iteration.
- **`archive/PLAN-<id>.md`** — one file per iteration that wrote a plan, outliving the iteration.

## The plugin's files

- **`workflow/templates/PLAN.md`** — one file: the empty plan an iteration starts from.

## The records

These live outside the repository, under the agent directory.

- **The iteration record** — `<agent-dir>/workflow/<project-slug>.<scope>.json`, one file per
  scope.
- **The session record** — one file per session, rather than per scope.
- **The request trace** — `<agent-dir>/workflow/<project-slug>.requests.jsonl`, one file per
  project, rather than per scope.

*See also:* [Workflow](./workflow.md)
*See also:* [Operations](./operations.md)
*See also:* [Spike iterations](./spike-iterations.md)
