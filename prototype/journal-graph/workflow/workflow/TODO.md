# TODO

Decisions the spec defers, and clean-ups that wait for something. One entry per item; move an entry into the spec once it is agreed what it should do.

## Gate criteria to automate

Each entry is a candidate to turn a `SHOULD` criterion of a gate into a `MUST` the harness checks.

- **Spec gate (`S2 → S3`):** run the mechanical check (`../spec-of-specs/src/check.ts`) on the
  current scope's spec sets and refuse
  `human: proceed` while it reports a defect. Today the spec gate has no criteria; decide which
  findings count as a defect before adding one. `spec-review.md` defines the spec review. Open: who runs
  it (independent of the author or not), when, and how in pi, where starting a second agent is harder.
- **Plan gate (`S3 → S4`):** refuse `agent: plan ready` while `PLAN.md` still equals the template, or
  while its Verification section names no quality check.
- **Build gate (`S4 → S6`):** let the harness run the tests and the quality checks the plan names, and
  refuse `agent: work done` on a failure.
- **Quick build gate (`S4Q → S6`):** let the harness run the tests and refuse `agent: work done` on a
  failure.

## Features

- **Classify undeclared tools:** when the harness detects a tool that doesn't declare whether it only
  reads, it recommends whether the tool may write, and a widget pops up where the human accepts the
  recommendation or changes it. Until then both harnesses refuse such a tool where the shell needs
  approval. To decide: what the recommendation is based on, where the answer is stored and for how
  long, and whether both harnesses share it.

## Clean-ups

- **Data of the plugin before iteration 17:** delete `src/pi/legacy.ts` once no session and no open
  iteration of that version is left. The file says where it is used.
- **Mechanical check, abbreviations:** `splitSentences` in `../spec-of-specs/src/check.ts` ends a
  sentence after "e.g." when code or a capital follows, so an overlong sentence can pass rule 8.
- **Mechanical check, false rule 1 hits:** `relativeLinks` in the same file reads a footnote
  (`[^1]: See …`) as a link, and cuts a link target at the first `)`, as in `./b(1).txt`.
- **Spike cleanup, absolute paths:** in a plan of the workflow scope, `renameBriefs` in
  `src/artifacts/spike-cleanup.ts` leaves the absolute path of an archived brief unchanged. The root
  of the scope ends in `/`, so the pattern looks for a double slash.
