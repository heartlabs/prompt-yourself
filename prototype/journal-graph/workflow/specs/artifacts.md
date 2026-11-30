# Artifacts

Everything below is per scope and lives under that scope's root, unless the entry says otherwise.
This file says what each artifact is. The rules that govern one live with the behaviour that
produces it.

- **`specs/*.md`** — the scope's specs, not bound to an iteration: no id, no archive, git is their
  history. A spec is described in [`spec.md`](./spec.md); `S2` writes one.
- **`PLAN.md`** — the plan of the scope's open iteration and nothing else, written from the
  template when the iteration starts. `S3` writes one.
- **`archive/PLAN-<id>.md`** — one file per iteration that wrote a plan, with a
  [status line](./glossary.md) when the iteration ended. When a plan moves there:
  [Coordination](./workflow.md). There is no single clear usecase for the archive. It serves as a
  way for the agent to recover context from past iterations if needed.
- **Spike artifacts** — a spike iteration's temporary spec and its scratch folder:
  [`spike-iterations.md`](./spike-iterations.md).
- **`workflow/templates/PLAN.md`** — the empty plan an iteration starts from. It belongs to the
  plugin definition, not to a scope.
- **The iteration record file** — `<agent-dir>/workflow/<project-slug>.<scope>.json`, next to the
  sessions and outside the repository, one per scope. It is the scope's open
  [iteration record](./glossary.md); repair mode and what a missing file means are in
  [`operations.md`](./operations.md).
- **The session record** — one per session rather than per scope: the one state per scope plus the
  scope that is current ([session record](./glossary.md)).
- **The request trace** — `<agent-dir>/workflow/<project-slug>.requests.jsonl`, one file per
  project rather than per scope. Every model request appends one line: state, scope, prompt-section
  hash, the tools the plugin asked for, and whether it patched the request. What reads it:
  [`operations.md`](./operations.md).
