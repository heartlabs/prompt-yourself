# Plan — iteration 12

> completed 2026-12-01

Technical plan for the work of this iteration. The spec is in `specs/`; where this
plan and a spec disagree, the spec wins and we stop.

- One iteration only. Every step concrete and verifiable.
- Do not plan past the spec. A gap is a spec problem: take the work back with
  `workflow_advance({ state: "S1" })`.
- This file is replaced when the next iteration starts. The finished plan is moved
  to `archive/PLAN-<id>.md`.

## Scope

Done in `S2`: `About` as a section type, any-level headings, three reference roles in
rule 24, the `artifacts.md` rewrite. This iteration finishes the shape: `orientation`
merged into `about section`, every rule that `artifacts.md` was carrying moved to the
file that owns the behaviour, and `artifacts.md` reduced to a pure inventory.

## Steps

1. `glossary.md`: delete `orientation`; `about section` gains "says what the file is
   and how to read it". Fix every entry that named orientation: `reference file`.
2. `spec.md` rule 22: "an `About` section and its orientation" becomes "an `About`
   section". Review items naming orientation follow.
3. `spec.md` rule 24, sixth sentence: "A spec file carries no iteration id and no
   archive." — the one inventory fact with no feature owner, and a property of the
   type rule 24 defines.
4. `artifacts.md` becomes the inventory: `About`, then one entry per artifact stating
   name, path, count, lifetime. No keyword, no requirement, no `Context`. Links
   allowed again, since rule 22 governs it.
5. `workflow.md`, `S3`: "The plan is one file, written from the template." — the
   cardinality the inventory gave up.
6. `workflow.md`, the archiving step: "One archived plan per iteration that wrote a
   plan, outliving the iteration."
7. `workflow.md`, where the template is read: "The template belongs to the plugin
   definition and not to a scope."
8. `operations.md`, records: "The iteration record is one file per scope."
9. `operations.md`, request path: "The trace is one file per project, one line per
   model request, and no line of it reaches the model."
10. `commands.md`, session switching: "The session record is one per session, holding
    the state of every scope that session owns."
11. Each of steps 5–10 deletes the matching sentence from `artifacts.md`, so the fact
    has one home.

## Verification

- **V1** `grep -rn orientation specs/` returns nothing.
- **V2** every term used in bold in `glossary.md` has an entry; every entry's term is
  used somewhere: the glossary stays sorted and one-to-one.
- **V3** `artifacts.md` contains no `MUST`, `SHOULD`, `MAY`, `*Why:*` or `## Context`.
- **V4** rules still number 1–24, in order, and every rule cited in the review list
  exists.
- **V5** `npm run check` — 204 pass, 0 fail, unchanged: this iteration touches no code.
- **V6** style gate A is 0, and no touched line exceeds 98 characters.
- **V7** `shasum` of `specs/`: five files differ — `spec.md`, `glossary.md`,
  `artifacts.md`, `workflow.md`, `operations.md`, `commands.md` — and nothing under
  `src/` or `test/`.

## Not planned

Rewriting `workflow.md`'s state blocks into `Context` and `Rules` sections. That is a
restructure of 115 blocks, and it needs the `Rules` convention decided first.
