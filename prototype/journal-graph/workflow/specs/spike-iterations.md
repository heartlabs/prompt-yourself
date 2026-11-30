# Spike iterations

Some work begins with a question, not with a requirement to build. The journal, or the spec,
cannot answer the question yet, and somebody has to measure the answer before anyone can decide
what to build. A spike iteration is an iteration of that kind: its two documents hold expectations
and findings instead of requirements and steps.

A spike adds no state, no gate, no slash command and no word to any state prompt. Everything in
[`workflow.md`](./workflow.md) applies unchanged.

## The pattern

A spike iteration **is** an iteration. It takes the iteration record and blocks the scope. It walks
`S1`–`S7` through the same gates. `/proceed n`, `/proceed s`, scope switches and the archive behave
as they do otherwise. Only the spec's file name marks a spike; nothing detects one at runtime.

The two documents hold different content:

- **The spec is temporary.** It states what the human *expects to learn*, not what is true when
  the work is done.
- **The plan carries the questions and the answers.** It holds the agent's strategy in detail, the
  questions the spike has to answer, and the results. Results live in the plan because the plan
  survives into the archive, so the findings stay readable beside the work that produced them.
- **`S4` measures and does not build the change.** Measurements, scripts, probes, throwaway
  prototypes. The data on disk is not a feature.
- **`S6` reviews the results.** The human tests whether the answers are there and whether they are
  trustworthy, then iterates through `S5` → `S4` like any other fix.

## The spec file

- The name is `specs/<topic>-spike.md`: the human supplies the topic and the plugin fixes the
  suffix. A spike spec is the only spec whose name ends in `-spike.md`.
- A spike spec is **not** a durable specification, and nobody promotes one. The content is
  expectations, and a rename would make a document that says what we hoped to learn claim what must
  be built. A later iteration writes the durable spec fresh.
- The file opens with this banner, so an agent that stumbles into it is not misled:

> **Not a specification.** This file states what the human expects to learn from a spike iteration.
> The measurements and the results live in the plan of the same iteration, never here. The durable
> specification is written after the spike, in a later iteration, and does not reuse this file.

## The plan

- The plan opens by naming the spike spec. The plain file name is enough; it does not have to be a
  link.
- The plan lists the questions as questions, one per line. Each question is answerable by data that
  this iteration produces, and each names the observation that would change the mind. A spike that
  ends with "looks bad" has produced nothing.
- The plan records the results next to the questions, so the archived plan reads as question →
  answer → consequence.
- The plan carries what the spike did *not* answer, so the next iteration knows where the holes
  are.

## The scratch folder

Throwaway code is allowed; leftovers are not.

- The scope root holds one folder, `spike-scratch/`: the project root in the project scope, the
  workflow root in the workflow scope. The plugin fixes the name, so cleanup is unambiguous and two
  spikes cannot collide; a scope holds one iteration anyway.
- The folder ignores itself: a `.gitignore` inside it holds `*` and `!/.gitignore`, so nothing
  placed there enters git. The one accepted consequence: that `.gitignore` shows as untracked
  until somebody commits it.
- The agent creates the folder with its shell when the work needs it. That means `S4`: the gated
  states have no shell, so the folder cannot exist earlier. The plugin provides no tool for this.
- The plugin deletes the folder when the iteration ends: on entering `S7`, and on `/proceed n`.
  Not on a scope switch, because a switch pauses the iteration, and the resume has to find its workbench. A missing folder is not an error.
- Nothing in the folder survives the iteration, by design: it is a workbench, not an artifact.

## Archiving the spec

- When the iteration ends at `S7`, the agent SHOULD copy the spike spec to
  `archive/<topic>-spike.md` and keep the basename. If the name is taken, the agent appends the
  iteration id.
- Nothing enforces the copy: no record, no status line, and nothing reads it. An agent that forgets
  costs the next iteration a file, not an inconsistency, and repair mode ignores a missing copy.
- The copy lets the next iteration read what the spike *expected* beside what the plan *found*.
