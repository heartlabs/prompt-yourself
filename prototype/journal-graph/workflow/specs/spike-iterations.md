# Spike iterations

## Context

Some iterations are about experimentation and discovering requirements rather than defining and implementing them. They are called spike iterations. Spike iterations never change the specification within themselves. Their output is data and temporary artifacts that support decision making for future iterations. At the same time they follow all the rules and steps of a normal iteration, just extending them slightly.

## The pattern

A spike iteration's workflow is the normal workflow: a spike adds no state, no gate, no event and no word to any
state section.

The differences:
- There is a dedicated spec document to a spike iteration which is temporary. The spec states what the human *expects to learn*, not what holds after the work.
- The plan holds the agent's strategy in detail, the questions the spike has to answer, and the results. 
  *Why:* the plan survives into the archive, so the findings stay readable beside the work that produced them.
- `S4`'s output becomes scripts, probes and throwaway prototypes needed to answer the spike's questions. `S4` also performs eventual measurements.
- `S6` reviews the spike results. The human evaluates the answers generated in the spike iteration.

## The spec file

- The human supplies the topic; the harness fixes the suffix. A spike spec is the only spec whose
  name ends in `-spike.md`.
- The file opens with this banner, so that an agent that stumbles into the file reads it correctly:

> **Not a specification.** This file states what the human expects to learn from a spike iteration.
> The measurements and the results live in the plan of the same iteration, never here. The durable
> specification is written after the spike, in a later iteration, and does not reuse this file.

## The plan

- The plan names above spike spec file below its heading.
- The plan lists the questions as questions, one per line. 
- Then the plan lists the exact strategies how to gather data or build prototypes to answer those questions and which results would impact the human's decision in which way.
- The plan records the results next to the questions, so the archived plan reads as question →
  answer → consequence.
- The plan carries what the spike leaves unanswered, so the next iteration knows which questions are
  still open.

## The scratch folder

Throwaway code is allowed; leftovers are not.

- The agent SHOULD NOT pick another folder name: a scope holds one iteration at a time, and a fixed
  name keeps cleanup unambiguous.
- If the folder does not exist, the agent can create it. The folder SHOULD contain a `.gitignore` ignoring all its contents. If the `.gitignore` is missing, the agent creates it as well.
- The harness deletes all the folder's contents when the iteration ends. A scope switch keeps the
  folder, because the resume has to find the workbench. A missing folder is not an error.

## Archiving the spec

When an iteration ends, the harness moves all `...-spike.md` files to the archive. If a name is already taken in the archive, it appends the iteration id. If that is taken it appends anything until filename is unique. It also replaces the references to the spec file name with its new name in the current iteration's plan only - if present.