# Artifacts

Unless an entry says otherwise, everything below is per scope and lives under that scope's root.
This file says what an artifact is. The rules that govern an artifact live with the behaviour that
produces the artifact.

- **`specs/*.md`** — the scope's specs, not bound to an iteration: no id, no archive, git is the
  history of the specs folder. `S2` writes a spec, which [`glossary.md`](./glossary.md) describes.
- **`PLAN.md`** — the plan of the scope's open iteration and nothing else, written from the
  template at the iteration start. `S3` writes the plan.
- **`archive/PLAN-<id>.md`** — one file per iteration that wrote a plan, with a [status
  line](./glossary.md) at the end of the iteration. When a plan moves to the archive:
  [Coordination](./workflow.md). There is no single clear usecase for the archive. When the agent
  needs context from a past iteration, the archive is where the agent finds the context.
- **Spike artifacts** — the temporary spec of a spike iteration and the scratch folder of a spike
  iteration: [`spike-iterations.md`](./spike-iterations.md).
- **`workflow/templates/PLAN.md`** — the empty plan an iteration starts from. The template belongs
  to the plugin definition, not to a scope.
- **The iteration record file** — `<agent-dir>/workflow/<project-slug>.<scope>.json`, next to the
  sessions and outside the repository, one per scope. The file is the scope's open
  [iteration record](./glossary.md); repair mode and what a missing file means are in
  [`operations.md`](./operations.md).
- **The session record** — one per session rather than per scope: the one state per scope plus the
  scope that is current ([session record](./glossary.md)).
- **The request trace** — `<agent-dir>/workflow/<project-slug>.requests.jsonl`, one file per
  project rather than per scope. Every model request appends one line: state, scope, prompt-section
  hash, the tools the plugin asked for, and whether the plugin patched the request. The trace never
  reaches the model; [`operations.md`](./operations.md) says what the trace is for.
