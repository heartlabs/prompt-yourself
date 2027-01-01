# AGENTS.md

Project rules for an AI agent working in this repository.

The **process** — which phase you are in, what you may touch, how you leave it — is owned by the workflow plugin in `workflow/` (spec: `workflow/workflow/README.md`). Its state prompt is injected every turn and is the authority; this file holds only what the plugin does not know about the project.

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
- State explicitly all assumptions you took (if any).
