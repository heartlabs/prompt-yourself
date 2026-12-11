# Spike iterations

## Context

Some iterations are about experimentation and discovering requirements rather than defining and
implementing them. They are called spike iterations. A spike iteration never changes the
specification itself, and it produces data and temporary artifacts that support decision making for
future iterations.

## The pattern

A spike iteration's workflow is the normal workflow. A spike adds no state, no gate, no event and no
word to the rules of any state.

The differences:
- A spike iteration holds a dedicated temporary spec. The spec states what the human *expects to
  learn*, not what holds after the work.
- In a spike iteration, the agent SHOULD NOT modify any spec but the temporary spec.
- The plan holds the agent's strategy in detail, the questions the spike has to answer, and the
  results.
  *Why:* the plan survives into the archive, so the findings stay readable beside the work that produced them.
- `S4`'s output becomes scripts, probes and throwaway prototypes needed to answer the spike's
  questions. `S4` also runs the measurements.
- `S6` is where the human evaluates the answers the spike produced.

## The spike's spec

- The file opens with this banner, so that an agent that stumbles into the file reads it correctly:

> **Not a specification.** This file states what the human expects to learn from a spike iteration.
> The measurements and the results live in the plan of the same iteration, never here. The durable
> specification is written after the spike, in a later iteration, and does not reuse this file.

## The plan

- The plan names the spec of the spike iteration below its heading.
- The plan lists the questions as questions, one per line.
- Then the plan lists the strategies for gathering data or building prototypes, and which result would
  move the human's decision which way.
- The plan records the results next to the questions, so the archived plan reads as question →
  answer → consequence.
- The plan carries what the spike leaves unanswered, so the next iteration knows which questions are
  still open.

## The scratch folder

The scope holds one scratch folder for throwaway code, named in `artifacts.md`.

- The agent MAY write throwaway code in the scratch folder.
- The agent SHOULD NOT pick another folder name: a scope holds one iteration at a time, and a fixed
  name keeps cleanup unambiguous.
- The agent SHOULD create a `.gitignore` in the scratch folder that ignores the folder's contents.
  *Why:* a scratch file that slips into a commit outlives the iteration it was thrown away with.
- The harness deletes all the folder's contents when the iteration ends. A scope switch keeps the
  folder, because the resume has to find the workbench. A missing folder is not an error.

## Archiving the spec

When an iteration ends, the harness moves the `...-spike.md` file to the archive. If the archive
already holds that name, the harness appends the iteration id. If that name is taken, the harness
appends characters until the name is unique. The harness also updates the references to the file
name in the current iteration's plan, when the plan names the file.