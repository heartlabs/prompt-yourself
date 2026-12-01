# Spike iterations

Some work begins with a question, not with a requirement to build. The journal, or the spec,
cannot answer the question yet, and somebody has to measure the answer before anyone can decide
what to build. A spike iteration is an iteration of that kind. The two documents of a spike
iteration hold expectations and findings instead of requirements and steps.

A spike workflow is a normal workflow. Every rule of a workflow applies to a spike, which adds no
state, no gate, no slash command and no word to any state section.

*See also:* [Workflow](./workflow.md)

## The pattern

A spike iteration is an iteration. A spike iteration takes the iteration record and blocks the scope
as any iteration does. The iteration walks `S1`–`S7` through the same gates. `/proceed n`,
`/proceed s`, scope switches and the archive behave as in any other iteration. Only the spec's file
name marks a spike iteration. Nothing detects a spike at runtime.

The two documents hold different content:

- **The spec is temporary.** The spec states what the human *expects to learn*, not what holds
  after the work.
- **The plan carries the questions and the answers.** The plan holds the agent's strategy in detail,
  the questions the spike has to answer, and the results. *Why:* the plan survives into the archive,
  so the findings stay readable beside the work that produced them.
- **`S4` measures and does not build the change.** Measurements, scripts, probes, throwaway
  prototypes. The data on disk is not a feature.
- **`S6` reviews the results.** The human tests whether the answers are there and whether they are
  trustworthy, then iterates through `S5` → `S4` like any other fix.

## The spec file

- The name is `specs/<topic>-spike.md`. The human supplies the topic; the plugin fixes the suffix.
  A spike spec is the only spec whose name ends in `-spike.md`.
- A spike spec is not a durable specification, and no later iteration promotes a spike spec into
  one. The content is expectations. A rename would turn a document that says what the human expects
  to learn into a claim about what to build. A later iteration writes the durable spec fresh.
- The file opens with this banner, so that an agent that stumbles into the file reads it correctly:

> **Not a specification.** This file states what the human expects to learn from a spike iteration.
> The measurements and the results live in the plan of the same iteration, never here. The durable
> specification is written after the spike, in a later iteration, and does not reuse this file.

## The plan

- The plan opens by naming the spike spec. A plain file name is enough: the plan does not need a
  link.
- The plan lists the questions as questions, one per line. Each question is answerable by data that
  the iteration produces. Each question names the observation that would change the human's mind. A
  spike that ends with "looks bad" has produced nothing.
- The plan records the results next to the questions, so the archived plan reads as question →
  answer → consequence.
- The plan carries what the spike leaves unanswered, so the next iteration knows which questions are
  still open.

## The scratch folder

Throwaway code is allowed; leftovers are not.

- The scope root holds one folder, `spike-scratch/`: the project root in the project scope, the
  workflow root in the workflow scope. The agent SHOULD NOT pick another name. Because a scope holds
  one iteration at a time, two spikes cannot collide, and a fixed name keeps cleanup unambiguous.
- The folder ignores itself: a `.gitignore` inside the folder holds `*` and `!/.gitignore`, so
  nothing placed in the folder enters git. The one accepted consequence: that `.gitignore` shows as
  untracked until somebody commits it.
- When the work needs the folder, the agent creates the folder with the shell. That means `S4`: the
  gated states have no shell, so the folder cannot exist earlier. The plugin provides no tool for
  this.
- When the iteration ends, the plugin deletes the folder: on entering `S7`, and on `/proceed n`. A
  scope switch keeps the folder, because a switch pauses the iteration and the resume has to find
  the workbench. A missing folder is not an error.
- Nothing in the folder survives the iteration, by design: the folder is a workbench, not an
  artifact.

## Archiving the spec

- When the iteration ends at `S7`, the agent SHOULD copy the spike spec to
  `archive/<topic>-spike.md` and keep the basename. If the name is taken, the agent appends the
  iteration id.
- Nothing enforces the copy: no record, no status line, and nothing reads the copy. An agent that
  forgets costs the next iteration a file, not an inconsistency, and repair mode ignores a missing
  copy.
- The copy lets the next iteration read what the spike *expected* beside what the plan *found*.
