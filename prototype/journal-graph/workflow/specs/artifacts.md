# Artifacts

## About

The artifacts of one project: what each one is called and where it lives. How many there are, how
long each one lasts and what writes it are in the spec that owns the artifact. A scope root also
holds the project's own code; this file lists only what the workflow writes and reads.

## The scope's artifacts

- The spec set lives in `specs/`, one `.md` file per spec.
- The temporary spec of a spike iteration lives at `specs/<topic>-spike.md`.
- The plan of the open iteration lives at `PLAN.md`.
- An archived plan lives at `archive/PLAN-<id>.md`.
- An archived temporary spec lives at `archive/<topic>-spike.md`.
- The scratch folder lives at `spike-scratch/`, and its ignore file at `spike-scratch/.gitignore`.

## The plugin's artifacts

- The plan template lives at `workflow/templates/PLAN.md`, relative to the project root.

*See also:* [Workflow](./workflow.md)

*See also:* [Pi plugin](./pi-plugin.md)

*See also:* [Spike iterations](./spike-iterations.md)
