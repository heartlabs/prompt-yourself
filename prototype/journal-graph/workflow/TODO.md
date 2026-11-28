# TODO

Gaps between the spec (`specs/workflow.md`) and the code. One entry per gap; move an
entry into the spec once it is agreed what it should do.

## The tool baseline

- A session whose baseline is **unknown** — first seen while the plugin already governed
  it, so no pre-governance set was ever observed — can never edit again, because the
  plugin refuses to guess what the human configured. An unknown baseline only withholds:
  no `edit`, no `write`, and no `bash` in the states that allow them. The recovery is
  manual and one-time: `/workflow disable`, then `/reload`, then `/workflow enable` — the
  start after the disable records the real set, because the plugin's own tools are not
  active when it captures. `toolBaseline` in `src/extension.ts`.
