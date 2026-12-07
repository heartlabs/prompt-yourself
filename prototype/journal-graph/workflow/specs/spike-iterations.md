# Spike iterations

## Context

Some work begins with a question, not with a requirement to build. The spec cannot answer the
question yet, and somebody has to measure the answer before anyone can decide what to build. A spike
iteration is an iteration of that kind: its two documents hold expectations and findings instead of
requirements and steps.

*See also:* [Workflow](./workflow.md)

## The pattern

A spike workflow is a normal workflow: a spike adds no state, no gate, no event and no word to any
state section. Only the spec's file name marks a spike iteration, and nothing detects a spike
at runtime.

The two documents hold different content:

- **The spec is temporary.** The spec states what the human *expects to learn*, not what holds after
  the work.
- **The plan carries the questions and the answers.** The plan holds the agent's strategy in detail,
  the questions the spike has to answer, and the results. *Why:* the plan survives into the archive,
  so the findings stay readable beside the work that produced them.
- **`S4` measures and does not build the change.** Measurement, scripts, probes and throwaway
  prototypes are the work, and the data on disk is not a feature.
- **`S6` reviews the results.** The human tests whether the answers are there and whether the
  answers are trustworthy.

## The spec file

- The name is `specs/<topic>-spike.md`. The human supplies the topic; the harness fixes the suffix. A
  spike spec is the only spec whose name ends in `-spike.md`.
- A spike spec is not a durable specification, and no later iteration promotes a spike spec into
  one. The content is expectations: a rename would turn what the human expects to learn into a claim
  about what to build. A later iteration writes the durable spec fresh.
- The file opens with this banner, so that an agent that stumbles into the file reads it correctly:

> **Not a specification.** This file states what the human expects to learn from a spike iteration.
> The measurements and the results live in the plan of the same iteration, never here. The durable
> specification is written after the spike, in a later iteration, and does not reuse this file.

## The plan

- The plan names the spike spec below its heading. A plain file name is enough: the plan does not
  need a link.
- The plan lists the questions as questions, one per line. The iteration produces the data that
  answers each question, and each question names the observation that would change the human's mind.
  A spike that ends with "looks bad" has produced nothing.
- The plan records the results next to the questions, so the archived plan reads as question →
  answer → consequence.
- The plan carries what the spike leaves unanswered, so the next iteration knows which questions are
  still open.

## The scratch folder

Throwaway code is allowed; leftovers are not.

- One folder holds the throwaway code: `spike-scratch/` inside the scope root. The agent SHOULD NOT
  pick another name: a scope holds one iteration at a time, and a fixed name keeps cleanup
  unambiguous.
- Git ignores the folder: a `.gitignore` inside it holds `*` and `!/.gitignore`, so nothing placed in
  the folder enters git. One consequence is accepted: that `.gitignore` shows as untracked until
  somebody commits it.
- The agent creates the folder with the shell once the work needs it. That means `S4`: the gated
  states have no shell, so the folder cannot exist earlier. The harness provides no tool for this.
- The harness deletes the folder when the iteration ends: on entering `S7`, and on
  `human: abandon`. A scope switch keeps the folder, because a switch pauses the iteration and the
  resume has to find the workbench. A missing folder is not an error.
- Nothing in the folder survives the iteration, by design: the folder is a workbench, not an
  artifact.

## Archiving the spec

- When the iteration ends at `S7`, the agent SHOULD copy the spike spec to `archive/<topic>-spike.md`
  and keep the basename. If the name is taken, the agent appends the iteration id.
- Nothing enforces the copy: no record, no status line, and nothing reads the copy. An agent that
  forgets costs the next iteration a file, not an inconsistency, and repair mode ignores a missing
  copy.
- The copy lets the next iteration read what the spike *expected* beside what the plan *found*.
