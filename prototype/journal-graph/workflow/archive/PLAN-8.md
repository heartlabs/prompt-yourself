# Plan — iteration 8

> completed 2026-11-30

Technical plan for the work of this iteration. The spec is in `specs/`; where this
plan and a spec disagree, the spec wins and we stop.

- One iteration only. Every step concrete and verifiable.
- Do not plan past the spec. A gap is a spec problem: take the work back with
  `workflow_advance({ state: "S1" })`.
- This file is replaced when the next iteration starts. The finished plan is moved
  to `archive/PLAN-<id>.md`.

## Steps

One iteration. Three **new** files in `specs/`, no existing file touched. Order: the glossary first (the other two must use its terms as written), then the spec of specs, then the entry point that lists both.

### Before step 1 — one conflict with the spec, to resolve before anything is written

`S4` says **Must not — change the spec**. The three files are specs by the agreed definition (`workflow.md` → Artifacts: every `.md` directly inside `specs/`), so creating them in `S4` contradicts that rule, and the human asked for exactly this in `S4`. Writing specs is `S2` work, and this iteration is past `G3`.

Three ways out, and the human picks one. The plan cannot decide this for them.

1. **Treat the three files as outside "the spec"**: they state how specs are written and which exist, not what the plugin must do. Then `S4` is fine, and a later iteration adds that distinction to the `specs` definition.
2. **One-time exception**: `S4` creates them anyway, the deviation recorded here and in the report. Nothing else in the iteration changes.
3. **Take the work back**: `workflow_advance({ state: "S1" })`, then `/proceed n` and a new iteration whose `S2` writes the files. Correct by the letter, and it costs an iteration id.

Until the human answers, `S4` does not write these files. Step 1 below is the plan for whichever option wins.

### 1 — `specs/glossary.md` (~40 lines)

`# Glossary`, then one purpose line: this file defines every load-bearing noun once, so a rule can use a term without re-explaining it.

Then the rule that binds it: a spec that uses a term in another sense is a defect and the definition here holds; a new load-bearing term is added here in the same edit that introduces it. *(One line. **A2** — not yet confirmed by the human, see Assumptions.)*

Then exactly **22 entries**, alphabetical, `- **term** — one sentence.` No sentence over 25 words. Each entry restates the meaning already in use; the source is fixed here so nothing is invented:

| term | meaning taken from |
| --- | --- |
| iteration | `workflow.md` → States, *Iteration* |
| iteration id | `workflow.md` → Coordination, last id bullet |
| pass | `workflow.md` → States, *Pass* |
| quick pass | `workflow.md` → States, *Pass* |
| gate | `workflow.md` → States, *Gates* |
| scope | `workflow-scopes.md` → Scope |
| scope root | `workflow-scopes.md` → Scope table |
| scope switch | `workflow.md` → States, *Scope switch* |
| workflow switch | `workflow.md` → States, *Workflow switch* |
| spec | `workflow.md` → Artifacts, first bullet |
| plan | `workflow.md` → Artifacts, `PLAN.md` bullet |
| archive | `workflow.md` → Artifacts, `archive/` bullet |
| status line | `workflow.md` → Artifacts, `> completed` / `> aborted` |
| iteration record | `workflow.md` → Artifacts, record bullet |
| session record | `workflow-scopes.md` → Per-session storage |
| tool baseline | `workflow.md` → `S8`, "whatever the session's baseline says" |
| handover | `workflow.md` → Handover, first bullet |
| notice | `workflow.md` → Handover, second bullet |
| blocked session | `workflow.md` → A blocked session |
| repair mode | `workflow.md` → Repair mode |
| spike iteration | `spike-iterations.md` → The pattern |
| badge | `workflow.md` → Pi UX, first paragraph |

Done when: 22 entries, alphabetical, each one sentence, and `grep -c '^- \*\*'` returns 22.

### 2 — `specs/spec.md` (~85 lines)

Seven sections, in this order.

**`## What a spec is`** — the contract, five rules (the human's answer about the reader of record):

- A spec is the single source of truth for the requirements and expectations of this project.
- Anything a spec does not state is not a requirement: the agent MAY change it. The agent MUST say what it changed and why, and MUST ask before a change that alters behaviour.
- A spec records the decisions the human took and the reason for each, so a past decision can be looked up.
- A spec states what is true when the work is done, never how to build it.
- A spec is edited only for a change the human agreed in `S1`, and is approved at `G3`.

**`## Conventions`** — `MUST`, `MUST NOT`, `SHOULD`, `MAY`, one line each, with the BCP 14 reference (RFC 2119 + RFC 8174). Capitals only; lowercase carries no obligation; used sparingly; normative text needs no keyword. One closing line: `SHOULD NOT`, `REQUIRED`, `SHALL` and `OPTIONAL` are not used, because no rule here needs them.

**`## Vocabulary`** — three lines: terms come from `glossary.md`, one meaning per term, no synonyms; a term used without a glossary entry is a defect.

**`## Style`** — the 16 rules agreed in `S1`, one sentence each, numbered `S1`–`S16` so a review can cite them:

1. `MAY` grants a permission to the agent inside one state, and nothing else.
2. `MUST` states a requirement the plugin enforces, or one the work cannot be done without.
3. `MUST NOT` states a prohibition.
4. `SHOULD` states a behaviour nothing enforces, and the sentence that follows gives the consequence of skipping it. Never used in place of `MUST`.
5. A constraint on configuration is not a permission: "a session holds at most one iteration per scope", not "may hold".
6. No escape clauses: *if necessary, where possible, as appropriate, if practicable, ideally, try to, prefer*.
7. One rule per sentence. *And*, *but*, *unless*, *or* and *otherwise* join rules only when the joined halves are one requirement.
8. No sentence over 25 words.
9. Active voice with the acting subject named: "the plugin writes the record", not "the record is written".
10. No pronouns for anything load-bearing; repeat the noun. *It* and *this* refer within one sentence only.
11. Condition first, action second.
12. Rules live in the state's Rules field only. *Purpose*, *Owner*, *Entered from*, *Guidelines* and *Exit* carry no rule the Rules field does not also carry.
13. Refusal is a rule, not an absence: each command in each state is → target, → noop, or → error.
14. A reason is one line, labelled `*Why:*`, placed after the rule it explains, and never load-bearing.
15. No implementation nouns in a rule: function names, pi event names, table names.
16. Bold only for defined terms, field labels and `*Why:*`; present tense only; no history.

**`## Precedence`** — one line stating that a conflict is resolved by this table and that the loser is edited, plus the table. Content is the precedence already stated in the three existing specs, consolidated once:

| file | governs | on conflict |
| --- | --- | --- |
| `spec.md` | how a spec is written | the spec is edited |
| `glossary.md` | the meaning of a term | the spec using the term is edited |
| `README.md` | which files exist and what each covers | the README is edited |
| `workflow.md` | the machine: states, gates, transitions | `workflow-scopes.md` holds about a scope; `spike-iterations.md` holds about a spike |
| `workflow-scopes.md` | the scope model | `workflow.md` holds about a state |
| `spike-iterations.md` | the spike pattern | `workflow.md` holds about the machine |

**`## Reviewing a spec`** — the four mechanical checks, one line each: every rule carries a keyword; no sentence over 25 words; every load-bearing term has a glossary entry; every command in every state is target, noop or error.

Done when: seven sections, 16 numbered style rules, a 6-row precedence table, and the file passes every check it prescribes for itself.

### 3 — `specs/README.md` (~30 lines)

- `# The workflow plugin: specifications`, then two sentences: what the plugin is (one line from `workflow.md`'s opening) and that this folder holds the whole contract.
- A table `file | what it governs` with one row per spec: `spec.md`, `glossary.md`, `workflow.md`, `workflow-scopes.md`, `spike-iterations.md`. `spec.md` is linked here once, and this table is the only place it is listed.
- One sentence on how a spec changes: agreed in `S1`, written in `S2`, approved at `G3`.
- One line naming the working notes that are **not** specs: `../TODO.md` (gaps between spec and code), `../GOTCHAS.md` (host traps), `../CACHE.md` (provider-cache investigation).

Done when: the five spec files each appear once, no file in `specs/` is missing from the table, and `spec.md` is linked exactly once.

### Assumptions

- **A1 — the entry point is `specs/README.md`.** The human asked to "add a README.md … that serves as entry point" and to not edit existing files, and `workflow/README.md` already is one. So this iteration creates the entry point inside `specs/` and leaves `workflow/README.md` untouched. Two entry points exist until a later iteration reconciles them; that is out of scope here.
- **A2 — the glossary wins over a spec's usage of a term.** Proposed in the previous turn and not explicitly confirmed. It is one line in `glossary.md`; if the human rejects it, the change is deleting that line.
- **A3 — the three new files join the spec set** (`specs/*.md`), so `S2` may edit them and they are never archived. Verified in `S3`: nothing enumerates the directory — `src/` uses `specsDir` as a path string only (`scope.ts:32`, `extension.ts:251`, `machine.ts:633`) and no test reads the folder, so the agent's prompt and the tests are unchanged by adding files.

### Not in this iteration

- Rewriting `workflow.md`, `workflow-scopes.md` or `spike-iterations.md` to the new style.
- Splitting the 328-line `workflow.md` (the structure question).
- Reconciling or removing `workflow/README.md` (A1).
- The stale `SPEC: ../../README.md` headers in `src/*.ts` (`scope.ts:4`, `iteration-record.ts:4`, `artifacts.ts:29`) — code, and the spec they name already points at `specs/`.

## Verification

**V1 — only the three new files changed.** At the start of `S4`, record the checksums; at the end, compare:

```
cd workflow && shasum specs/workflow.md specs/workflow-scopes.md specs/spike-iterations.md
```

Same output before and after, and `ls specs` (run from `workflow/`) shows 6 files. Expected: unchanged, three new names.

**V2 — no lowercase obligation words in the new files.** Word boundaries are spelled `([^A-Za-z_]|^)` because macOS `grep` does not reliably take `\b`.

```
grep -nE '(^|[^A-Za-z_])(must|shall|should|may|might|could)([^A-Za-z_]|$)' workflow/specs/README.md workflow/specs/spec.md workflow/specs/glossary.md
```

Expected: no output. A hit means the word is used as plain English, which the style forbids; rewrite the line.

**V3 — no banned words.**

```
grep -niE '(^|[^A-Za-z_])(adequate|appropriate|sufficient|relevant|significant|proper|clearly)([^A-Za-z_]|$)|if necessary|where possible|as appropriate|ideally' workflow/specs/README.md workflow/specs/spec.md workflow/specs/glossary.md
```

Expected: no output. A hit is a vague or escape clause; replace with the concrete rule or delete.

**V4 — sentence length.** One sentence per period-terminated segment. Splitting only on `.` is deliberate: macOS `awk` supports a single character as the record separator and not a regex, so `?` and `!` sentences are not measured and the command can under-flag, never over-flag.

```
for f in workflow/specs/README.md workflow/specs/spec.md workflow/specs/glossary.md; do awk -v RS='.' 'NF>25 {print FILENAME": "FNR": "NF" words"}' "$f"; done
```

Expected: no output. Every hit is split into two sentences, not trimmed.

**V5 — the keyword set is the only one used.**

```
grep -oE '(MUST NOT|MUST|SHOULD|MAY)' workflow/specs/spec.md | sort | uniq -c
```

Expected: only these four tokens, each at least once (the `Conventions` section defines all four). Any other obligation spelling was already caught by V2.

**V6 — the entry point is complete and links once.**

```
cd workflow/specs && ls | grep -v '^README.md$' | sort > /tmp/have && grep -oE '\./[a-z-]+\.md' README.md | sed 's|\./||' | sort -u > /tmp/linked && diff /tmp/have /tmp/linked && grep -c '](\./spec\.md)' README.md
```

Expected: no diff output (no spec missing from the table, none invented), then `1` (the spec of specs is linked exactly once).

**V7 — the two reference files have their agreed shape.** Glossary: 22 entries, and they are in alphabetical order (`sort -c` prints nothing and exits 0 when already sorted). Spec of specs: exactly 16 numbered style rules.

```
grep -c '^- \*\*' workflow/specs/glossary.md
grep '^- \*\*' workflow/specs/glossary.md | sed 's/^- \*\*//; s/\*\*.*//' | sort -c
grep -cE '^[0-9]+\. ' workflow/specs/spec.md
```

Expected: `22`, then no output, then `16`.

**V8 — no code or test change to prove.**

```
cd workflow && npm run check
```

Expected: typecheck and tests pass, as before the change. This is a guard only: `S3` established that nothing reads the `specs/` directory, so a pass is evidence of no breakage, not of the change.

**Uncertainty to report, not to hide:** V4 measures only period-terminated segments, so a long sentence ending in `?` or `!` passes unmeasured. If V4 returns no output while a line reads long, the length claim rests on the reading, not on the command.
