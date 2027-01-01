# Compilation

*See also:* [Journal → Graph](./journal-graph.md)

## Who acts

- **Compiler** — the program that runs the compilation, checks changes to the graph and refuses
  those that break a rule.
- **Compile agent** — the LLM in every role of the compilation, including the survey and the dating
  of files. The LLM is hosted DeepSeek.
- The compiler refuses every change that breaks a `MUST` or a `MUST NOT` on the compile agent.
- A `SHOULD` or a `SHOULD NOT` on the compile agent is an instruction the compile agent follows.
  *Why:* These rules need judgement, which the compiler does not have.

## From files to entries

A **journal** is a folder tree of markdown files that form one chronological record.

`compile <folder>` scans the folder recursively for `**/*.md`. One file is one day's entry.

- The compile agent first surveys the whole journal and derives an extraction **strategy**. The
  strategy says how dates are encoded, what counts as one event, what is boilerplate and how
  entities are named.
- The compile agent follows the strategy for every entry. The compiler stores the strategy for
  inspection.
- The compile agent assigns each file a date from its content and/or path — never filesystem
  timestamps. The compiler holds no hardcoded date rule.
- The compiler skips and reports files without a determinable date.
- When several files have the same date, the compiler keeps the first file it finds. The compiler
  skips and reports every other file with that date.

## From entries to the graph

- The compiler compiles entries chronologically.
- Per entry the compile agent first extracts events, then updates the read model.
- For the update, the compile agent sees only the strategy, the entry, the entry's events and the
  whole read model.
- The compile agent sees every edge, current or ended, with its expectation or its ending, its weight
  and its recency.
  *Why:* Ended edges are how the compile agent knows that something already stopped.
- For every change, the compile agent MUST name the event(s) that caused the change.
- To revive an ended edge, the compile agent MUST name the edge by id. The compiler refuses
  a new edge that has the same entities, direction and caption as an ended edge.

## Refusals

- The compiler refuses inconsistent changes. The compiler coerces, guesses or silently drops
  nothing.
  *Example:* an unknown id, an empty caption, or changes that contradict each other.
- A refusal names the refused change, the rule the change broke and what to do instead.
- Accepted changes stay applied.
- After its first attempt at an entry, the compile agent has at most three further rounds to fix the
  refused changes. If the last round still has a refused change, the compiler cancels the
  compilation with an error.
- The compiler retries malformed model output within a global budget. When the retries exceed the
  budget, the compiler cancels the compilation.
- The compile report lists every refusal and the outcome of every accepted change.
