# Spike iterations

## Context

Some work does not begin with a requirement to build. It begins with a question the journal — or the
spec — cannot answer yet, and the answer has to be measured before anyone can decide what to build.
We ran one of those as an ordinary iteration: the human wrote down what they expected to learn, the
agent turned it into questions and measurements, and the answers ended up in the plan, which the
archive then preserved for the next iteration to read.

This file makes that the pattern: what a spike iteration is, how its two documents differ from a
normal iteration's, where throwaway code lives, and what the plugin does mechanically — which is
almost nothing.

The state machine itself — states, gates, coordination, UX — is specified in
[`workflow.md`](./workflow.md). Nothing here adds a state, a gate, a command or a word to any state
prompt.

## The pattern

A spike iteration **is** an iteration. It takes the iteration record, it blocks the scope, it walks
`S1`–`S7` through the same gates, and `/proceed n`, `/proceed s`, scope switches and the archive
behave exactly as they do otherwise. The only marker is the spec's file name: nothing detects a
spike at runtime.

What differs is what the two documents hold:

- **The spec is temporary.** It is `specs/<topic>-spike.md` and it states what the human *expects to
  learn*, not what should be true when the work is done. It opens with a banner saying so.
- **The plan carries the questions and the answers.** The plan holds the agent's strategy in detail,
  the exact questions the spike must answer, and the results. Results live in the plan because the
  plan is what survives: when the next iteration of the scope starts, it moves to
  `archive/PLAN-<id>.md`, and the findings stay readable next to the work that produced them.
- **`S4` is running the spike, not building the change.** Measurements, scripts, probes, throwaway
  prototypes. What ends up on disk is data, not a feature.
- **`S6` reviews the results.** The human tests whether the answers are there and whether they are
  trustworthy, then iterates through `S5` → `S4` like any other fix.

## The spec file

- Named `specs/<topic>-spike.md`, where the topic comes from the human and the suffix is fixed. A
  spike spec is the only kind of spec whose name ends in `-spike.md`.
- It is **not** a durable specification and is never promoted into one: its content is expectations,
  and turning it into a requirement by renaming would make a document that says what we hoped to
  learn claim what must be built. The durable spec is written fresh in a later iteration.
- It opens with this banner, so an agent that stumbles into it is not misled:

> **Not a specification.** This file states what the human expects to learn from a spike iteration.
> The measurements and the results live in the plan of the same iteration, never here. The durable
> specification is written after the spike, in a later iteration, and does not reuse this file.

## The plan

- Opens by naming the spike spec — the plain file name is enough, it does not have to be a link.
- List the questions as questions, one per line, each answerable by data produced in this iteration,
  and each with the observation that would change the mind. A spike that ends with "looks bad" has
  produced nothing.
- Records the results next to the questions, so the archived plan reads as question → answer →
  consequence.
- Carries what the spike did *not* answer, so the next iteration knows where the holes are.

## The scratch folder

Throwaway code is allowed; leftovers are not.

- One folder per scope root, `spike-scratch/` — the project root in the project scope, the workflow
  root in the workflow scope. The name is fixed, so cleanup is unambiguous and two spikes cannot
  collide (a scope holds one iteration anyway).
- It is self-ignoring: a `.gitignore` inside it containing `*` and `!/.gitignore`. Nothing placed
  there enters git. The one consequence accepted: that `.gitignore` shows up as untracked until
  somebody commits it.
- The agent creates it, with its shell, when the work needs it — that means in `S4`; the gated
  states have no shell, so it cannot exist earlier. No tool is provided for this.
- The plugin deletes the folder when the iteration ends: on entering `S7`, and on `/proceed n`. Not
  on a scope switch — the iteration is paused there, and resume must find its workbench. A missing
  folder is not an error.
- Nothing in it survives the iteration, by design: it is a workbench, not an artifact.

## Archiving the spec

- When the iteration ends at `S7`, the agent **should** copy the spike spec to
  `archive/<topic>-spike.md`, keeping the basename. If the name is taken, append the iteration id.
- It is not enforced: no record, no status line, nothing reads it. An agent that forgets costs the
  next iteration a file, not an inconsistency, and repair mode ignores a missing copy.
- The point is that the next iteration can still read what the spike *expected* while it reads what
  the plan *found*.

## Precedence

Everything in [`workflow.md`](./workflow.md) applies unchanged. Where the two files seem to disagree
about a mechanism — states, gates, ownership, records, the archive of the plan — `workflow.md` wins
and this file is wrong.
