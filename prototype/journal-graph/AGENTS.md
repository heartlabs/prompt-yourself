# AGENTS.md

Instructions for an AI agent working in this repository. Read this before touching anything.

## Workflow — one phase at a time

1. **Alignment** — ask clarifying questions until the requirement is unambiguous.
2. **Spec** — update `SPEC.md`. Only explicit instructions, concise, no implementation details.
3. **Plan** — update `PLAN.md` with the technical steps for the current iteration.
4. **Implementation** — build exactly what the plan says.
5. **Evaluation** — hand it to the human, collect feedback, go back to 1.

Stop at every boundary between phases and wait for an explicit go. Approval of one phase is not approval of the next.

## Do not run ahead

- Do the current step only. No "while I'm here" refactors, no extra features, no preemptive optimizations, no unrequested documentation.
- If something looks like it needs a decision, ask. Do not decide on behalf of the human and do not assume agreement from silence.
- If implementation requires deviating from the plan or the spec, **stop before doing it** and report. Coming back after several steps is worse than coming back early.
- When a question was answered with "whatever is easiest / fine / you decide", treat that detail as unconstrained: don't lock it into the spec and don't build machinery around it.

## Cost and consent

- **Never compile the full journal (`sample-journal/`) without explicit consent, every time.** It takes ~15–19 min and millions of tokens.
- Compiling `sample-journal-25/` (~5 min, ~520k prompt tokens) is the mandatory verification step for a compilation change; it needs no consent.
- All iteration happens on `sample-journal-25/` (first 25 chronological entries) which you can use to verify your changes after the implementation phase.

## Quality rules

- No optimization lands without an A/B measurement on `sample-journal-25/` showing it doesn't hurt the graph.
- Prefer measurements over confidence. If you have no evidence, say "no evidence".
- When a choice could go either way, prefer the simpler behaviour that can be changed later.

## Reporting

- Keep reports short: what changed, how it was verified, what is still uncertain.
- State explicitly what was *not* run or *not* verified.
- State explicitly all assumptions you took (if any)
