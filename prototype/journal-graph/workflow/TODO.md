# TODO

Gaps between the spec (`specs/workflow.md`) and the code, and decisions the spec defers. One entry
per item; move an entry into the spec once it is agreed what it should do.

## Gate criteria to automate

Each entry is a candidate to turn a `SHOULD` criterion of a gate into a `MUST` the harness checks.

- **Spec gate (`S2 → S3`):** run the spec-review probe on the current scope's `specs/` and refuse
  `human: proceed` while it reports a defect. Today the spec gate has no criteria; decide which probe
  findings count as a defect before adding one.
- **Plan gate (`S3 → S4`):** refuse `agent: plan ready` while `PLAN.md` still equals the template, or
  while its Verification section names no quality check.
- **Build gate (`S4 → S6`):** let the harness run the tests and the quality checks the plan names, and
  refuse `agent: work done` on a failure.
- **Quick build gate (`S4Q → S6`):** let the harness run the tests and refuse `agent: work done` on a
  failure.
