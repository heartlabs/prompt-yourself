# Plan — iteration 9

> aborted 2026-11-30

Technical plan for the work of this iteration. The spec is in `specs/`; where this
plan and a spec disagree, the spec wins and we stop.

- One iteration only. Every step concrete and verifiable.
- Do not plan past the spec. A gap is a spec problem: take the work back with
  `workflow_advance({ state: "S1" })`.
- This file is replaced when the next iteration starts. The finished plan is moved
  to `archive/PLAN-<id>.md`.

## Steps

### Pass A — move, do not rewrite

Content moves byte-identical. Only a new `# ` title, heading levels and link targets change.
Pass A and Pass B never share a step, so each diff is reviewable on one axis.

1. **Snapshot.** `cp -r specs /tmp/specs-before` — the baseline every later diff is taken against.
2. **`artifacts.md`.** Move `## Artifacts` (its lead line and seven bullets, verbatim) out of
   `workflow.md` into a new file titled `# Artifacts`. Nothing added, nothing reordered.
3. **`operations.md`.** Move `### Repair mode`, `### A lost iteration record file`, `### Headless
   modes`, `### Turning it off`, `## Running the plugin` and `### Manual checks` out of
   `workflow.md` into a new file titled `# Operations`, in that order, as `## ` sections.
4. **`commands.md`.** Move the command list of `## Commands`, its three closing paragraphs (the
   error rule, the three dialogs, the key) and `### Handover` out of `workflow.md`, plus the `⌘P`
   paragraph from `## Pi UX`, into a new file titled `# Slash commands`. Order: the command list,
   dialogs, the key, handover.
5. **Repoint the links** in the four remaining files so the moved facts stay reachable:
   `workflow.md` → `commands.md`, `artifacts.md`, `operations.md`; keep every anchor phrase
   ("see Commands", "see Repair mode", "see Handover") and make it a relative link.
6. **Pass A gate.** Run V1–V4. Pass A is done only when V1's diff is empty apart from the lines
   listed in step 5. If anything else differs, the move was a rewrite: revert and redo.

### Pass B — style, one file per step, leaf files first

Each step applies `specs/spec.md` to one file and nothing else: sentences ≤25 words, active voice
with the actor named, one rule per sentence, condition first, no pronoun for a load-bearing noun,
no escape clause, `MUST`/`MUST NOT`/`SHOULD`/`MAY` only in capitals and only where the level
matters, bold only for a defined term or a label, present tense, and `*Why:*` for a reason that
must be kept — everything else a reason says is deleted.

7. **`spike-iterations.md`** — plus its "where they disagree, X wins" sentence, which is a
   contradiction with `## Conflicting rules`. Delete the clause, do not reconcile it.
8. **`workflow-scopes.md`** — the style pass only. It carries no wins sentence: the two that exist
   are `workflow.md:10` and `spike-iterations.md:5`, so nothing is deleted from this file.
9. **`artifacts.md`** — the style pass. Its bullets run 25–60 words each and carry several rules
   apiece, so expect real restructuring with no change of fact.
10. **`commands.md`** — heading `## Commands` → `## Slash commands`; "a command never reaches the
    model" and its neighbours become "a slash command".
11. **`operations.md`** — the style pass. The shell rules stay behind (A2); only recovery and
    switches live in this file.
12. **`workflow.md`** — last, because it links to all of them. Its intro loses the sentence
    "Where the two disagree about the scope model that file wins, about a state this one" and
    keeps the pointer to `workflow-scopes.md`. Every remaining bare *command* becomes *slash
    command* or *shell command*, including the heading `### Running commands` → `### Running shell
    commands` and `workflow_state`'s "valid commands" → "valid slash commands".
13. **Gate.** Run V5–V9 and V11.

## Verification

All commands run from `workflow/specs/` unless stated. `S4` has the shell free; none of these
needs approval.

- **V1 — nothing lost.** `grep -hv '^#' /tmp/specs-before/workflow.md | sed '/^$/d' | sort` versus
  the same over the new `workflow.md`, `artifacts.md`, `operations.md`, `commands.md`: the diff
  holds only the lines changed in step 5.
- **V2 — nothing duplicated.** `grep -h '^- ' *.md | sort | uniq -d` is empty.
- **V3 — links resolve.** Every relative `*.md` target in `specs/*.md` exists.
- **V4 — reachability.** Following relative links to a fixpoint from `README.md` reaches every
  file in `specs/`; every target resolves. This is the README's own rule.
- **V5 — no adjudication.** `grep -nE 'disagree.{0,30}win' *.md` is empty. The two known lines are
  `workflow.md:10` and `spike-iterations.md:5`; *wins* at `workflow.md:216` (the record over the
  session's memory) and `:292` (the last editor factory) state a fact, not a conflict, and stay.
- **V6 — terminology.** `grep -oEi '(slash |shell )?commands?' *.md | sort | uniq -c`: bare
  *command* is 0 outside `bash_approved(command, purpose, why_safe)` and the `# Slash commands`
  title.
- **V7 — keywords.** `grep -nE '(^|[^A-Za-z_])(must|shall|should|may) ' *.md` is empty.
- **V8 — sentence length.** Per file: `awk '{a=a $0 " "} END{gsub(/\. /,".\n",a);
  n=split(a,s,"\n"); for(i=1;i<=n;i++){m=split(s[i],w," "); if(m>25) print FILENAME": "m}}'
  <file>` reports nothing. Table rows are exempt and are expected to flag.
- **V9 — glossary.** 25 entries, `sort -c` clean, and every bold term defined there is used with
  that sense in the files above.
- **V10 — ownership map.** Manual: each section of each file falls under a row of
  `README.md#where-each-fact-lives`. A section with no owning row is a spec gap, not a plan gap.
- **V11 — nothing else broke.** `cd .. && npm run check` — typecheck and the 202 tests. No code is
  touched; this only proves that no test reads these paths.

## Assumptions

- **A1 — the display facts stay in `workflow.md`.** The badge and `### What the agent sees` are
  the display side of the states `workflow.md` owns; the ownership map's row for it summarises
  rules and does not name them. Silence is freedom: the map does not forbid the placement, and the
  facts still have exactly one home. The row's wording may want a clause later; that is a spec
  edit and does not belong to `S4`.
- **A2 — the shell rules stay in `workflow.md`.** `### Running commands` elaborates the "Command
  execution" and "Enforcement" conventions rather than recovery, so it is not moved to
  `operations.md`, whose row names "running the plugin", not running shell commands.
- **A3 — `README.md`, `glossary.md` and `spec.md` are not touched.** They are the approved spec of
  this iteration and were finished in `S2`.

## Stops

- A step that needs `README.md`, `glossary.md` or `spec.md` changed contrary to A3: stop and go to
  `S3`, not `S1` — the plan is what is wrong.
- A fact that belongs to two of the split files: stop, and report it rather than choosing.

## Not run

- The full journal compile: not involved, this iteration touches no code path.
- Stale `SPEC: ../../README.md` headers in `src/scope.ts:4`, `src/iteration-record.ts:4` and
  `src/artifacts.ts:29`: reported in an earlier iteration, still out of scope here — code is not
  edited in this iteration, and the headers keep pointing at the entry-point README, which does not
  move.
