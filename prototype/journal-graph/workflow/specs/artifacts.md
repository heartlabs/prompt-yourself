# Artifacts

## About

The artifacts of one project: what each one is called and where it lives. How many there are, how
long each one lasts and what writes it are in the spec that owns the artifact. A scope root also
holds the project's own code; this file lists only what the workflow writes and reads.

## The scope's artifacts

- The spec set lives in `specs/`, one `.md` file per spec. A spike brief in `specs/` is not part of
  the spec set.
- A spike brief lives at `specs/<topic>-spike.md`.
- The plan of the open iteration lives at `PLAN.md`.
- An archived plan lives at `archive/PLAN-<id>.md`.
- An archived spike brief lives at `archive/<topic>-spike.md`, unless the archive already holds that
  name.
- The scratch folder lives at `spike-scratch/`, and its ignore file at `spike-scratch/.gitignore`.

## The plugin's artifacts

- The plan template lives at `workflow/templates/PLAN.md`, relative to the project root.
- The stored open iteration of a scope lives at `<agent-dir>/workflow/<project-slug>.<scope>.json`,
  outside the repository.

*See also:* [Workflow](./workflow.md)

*See also:* [Pi plugin](./pi-plugin.md)

*See also:* [Spike iterations](./spike-iterations.md)
