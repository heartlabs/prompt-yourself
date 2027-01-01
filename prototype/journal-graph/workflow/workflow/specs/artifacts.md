# Artifacts

## About

The artifacts of one project: what each one is called and where it lives. How many there are, how
long each one lasts and what writes it are in the spec that owns the artifact. A scope root also
holds the project's own code; this file lists only what the workflow writes and reads.

## The scope's artifacts

- Each spec set lives in the folder `workflow.md` names for it, one `.md` file per spec.
- A spike brief lives at `<topic>-spike.md` in the folder of any spec set of the scope. The spike
  brief is not part of that spec set.
- The plan of the open iteration lives at `PLAN.md`.
- An archived plan lives at `archive/PLAN-<id>.md`.
- An archived spike brief lives at `archive/<topic>-spike.md`, unless the archive already holds that
  name.
- The scratch folder lives at `spike-scratch/`, and its ignore file at `spike-scratch/.gitignore`.

## The harness's artifacts

- The plan template lives at `workflow/workflow/templates/PLAN.md`, relative to the project root.
- The stored open iteration of a scope lives at `<workflow-dir>/<project-slug>.<scope>.json`,
  outside the repository. For every harness, `<workflow-dir>` is `~/.workflow`, unless the
  environment variable `WORKFLOW_DIR` names another folder.

*See also:* [Workflow](./workflow.md)

*See also:* [Pi plugin](./pi-plugin.md)

*See also:* [Claude plugin](./claude-plugin.md)

*See also:* [Spike iterations](./spike-iterations.md)
