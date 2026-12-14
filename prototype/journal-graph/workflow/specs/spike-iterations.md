# Spike iterations

## Context

Some iterations are about experimentation and discovering requirements rather than defining and
implementing them. They are called spike iterations. A spike iteration never changes the
spec set itself, and it produces data and temporary artifacts that support decision making for
future iterations.

## The pattern

A spike iteration's workflow is the normal workflow. A spike iteration adds no state, no gate, no
event and no word to the rules of any state. Nothing detects a spike iteration: the cleanup at the
end of every iteration acts on the spike files that are present.

The differences:
- A spike iteration holds a spike brief. The spike brief states what the human *expects to learn*,
  not what holds after the work.
- In a spike iteration, the agent SHOULD NOT modify any spec.
  *Why:* the durable spec is written in a later iteration, once the spike iteration has answered
  its questions.
- The plan holds the agent's strategy in detail, the questions the spike iteration has to answer,
  and the results.
  *Why:* the plan survives into the archive, so the findings stay readable beside the work that produced them.
- In `S4`, the agent writes the scripts, probes and throwaway prototypes that answer the questions,
  and runs the measurements.
- In `S6`, the human evaluates the answers the spike iteration produced.

## The spike brief

- The spike brief opens with this banner, so that an agent that stumbles into the file reads it
  correctly:

> **Not a specification.** This file states what the human expects to learn from a spike iteration.
> The measurements and the results live in the plan of the same iteration, never here. The durable
> specification is written after the spike, in a later iteration, and does not reuse this file.

## The plan

- The plan names the spike brief below its heading.
- The plan lists the questions as questions, one per line.
- Then the plan lists the strategies for gathering data or building prototypes, and which result
  moves the human's decision which way.
- The plan records the results next to the questions, so the archived plan reads as question →
  answer → consequence.
- The plan carries what the spike iteration leaves unanswered, so the next iteration knows which
  questions remain.

## The scratch folder

The scope holds one scratch folder for throwaway code, named in `artifacts.md`.

- The agent MAY write throwaway code in the scratch folder.
- The agent SHOULD NOT pick another folder name.
  *Why:* a scope holds one iteration at a time, and a fixed name keeps cleanup unambiguous.
- The agent SHOULD create a `.gitignore` in the scratch folder that ignores the folder's contents.
  *Why:* a scratch file that slips into a commit outlives the iteration it was thrown away with.

## The spike cleanup

The cleanup runs when any iteration ends, as `workflow.md` states.

- The harness deletes all the contents of the scratch folder. A missing folder is not an error.
- A scope switch keeps the scratch folder, because the resume has to find the folder.
- The harness moves every spike brief in `specs/` to the archive.
- When the archive already holds the name, the harness appends the iteration id. When that name is
  taken as well, the harness appends characters until the name is unique.
- When the plan names a moved spike brief, the harness updates the file name in the plan.
