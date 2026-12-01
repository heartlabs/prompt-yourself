# Plan — iteration 10

> completed 2026-12-01

Two jobs.

**1. The mechanism (done).** `specs/spec.md` now separates a requirement from the context that
explains it:

- Rule 10 is narrowed: a pronoun for a load-bearing noun is still forbidden, a demonstrative, an
  expletive or a possessive whose referent is not load-bearing stays.
- One preamble sentence exempts `*Why:*` lines and `## Context` sections from rules 9, 10 and 11.
- Rule 17 marks the region: a `## Context` section holds why the thing exists, and no requirement.
  A keyword, an artifact path and a transition arrow do not appear inside one.
- Two review items check the region from both sides. `glossary.md` defines **context section**.

**2. The audit (this plan).** Classify every block of every spec file as context, orientation,
requirement, reason or reference, so the human can rule on the classification before any file is
restructured. The human's ruling is the point: a misplaced pronoun makes a sentence worse, and
moving a requirement into a context section deletes its authority. I must not decide that alone.

The restructure itself is iteration 11. It runs on these rulings and changes no classification.

## File types — ruled by the human in `S4`

A spec file is **requirement** or **reference**, never both.

| type | files | may hold |
| --- | --- | --- |
| requirement | `spec.md`, `artifacts.md`, `commands.md`, `operations.md`, `workflow.md`, `workflow-scopes.md`, `spike-iterations.md` | requirement, context, reason |
| reference | `README.md`, `glossary.md` | reference, orientation |

Consequences, all of which this plan carries:

- Orientation and reference stop being kinds a requirement file may claim. That is what made
  `artifacts.md` ambiguous: it is a requirement file, whose entries state the invariants of each
  file (count, location, lifetime) and nothing about who may touch it.
- Every rule about the spec set itself moves to `spec.md`: the index's reachability (already there
  as rule 18), the lexicon rules, and the file typing itself.
- `spec.md` gains rules 19–24: three for the file types, three for the vocabulary it takes from
  `glossary.md`. Its boundary becomes "rules about specs as artifacts", while the behaviour of the
  workflow stays in the behaviour files. One sentence in `spec.md` states that boundary.
- `glossary.md` gives up five sentences: §2 (defined here, once — plus its reason), §3 (two rules),
  §9 ("gates are *passed*") and §21 ("which starts no turn", a duplicate of `commands.md`).
  `README.md` gives up nothing; it is already orientation plus two tables.
- No file declares its type. The whitelist in rule 19 decides: two reference files, everything else
  a requirement file. A declaration would be a second home for a fact the whitelist already states.
- `glossary.md` gains `requirement file`, `reference file` and `orientation`, because rules 19–21
  use them and the vocabulary rule demands an entry. 32 → 35 entries.

## The five kinds

| kind | answers | test |
| --- | --- | --- |
| context | why this exists | deleting it costs motivation, not behaviour |
| orientation | what this document is, what it points at | deleting it costs a signpost |
| requirement | what must happen, who does it, what is refused | an action can contradict it |
| reason | why this rule and not another | it explains the rule above it |
| reference | what exists where | a map, a list of terms, a table |

A requirement file holds the first three columns' kinds 1, 3 and 4. A reference file holds kinds 2
and 5. The table stays because the audit needs five names to classify a block; the file-type table
above decides which of the five may appear where.

## Steps

**1. Build three extractors, so every list is reproducible.** `/tmp/wf/extract.py`, three modes:

- `drift` — a sentence carrying `MUST`, `MUST NOT`, `SHOULD`, `SHOULD NOT` or `MAY` inside a
  paragraph that is otherwise explanatory. These are requirements in the wrong place, and rule 12
  decides them, not taste.
- `dupe` — a rule stated in a preamble that is stated again in a state block, matched by shared
  content words and reported with both locations.
- `reason` — a sentence with an explicit reason marker: `because`, `so`, `since`, or a second clause
  after a semicolon. Each is a `*Why:*` candidate.

The audit records the command line for each, so the human can re-run it.

**2. Build the block inventory.** `/tmp/wf/blocks.py` prints every block of every file with a
stable id — `workflow.md§12` — using the same splitter the style checker uses: a bullet with its
continuation lines is one block, a paragraph is one block, a table is one block, a heading is one.

**3. Write `workflow/CONTEXT-AUDIT.md`.** One section per file, smallest first, so the pattern can
be checked on three short files before the 455-line one:

1. `README.md`, `artifacts.md`, `glossary.md` — the calibration set.
2. `spike-iterations.md`, `workflow-scopes.md`.
3. `operations.md`, `commands.md`, `spec.md`.
4. `workflow.md`.

Each section holds a table with one row per block:

| id | first words | kind | why | ruling |
| --- | --- | --- | --- | --- |

- `kind` is one of the five, or `?`. **`?` means I cannot tell without knowing your intent** — the
  sentence has explanatory form and constraint content, or the reverse. Every `?` carries one
  question a yes or no answers.
- `why` is one line: the test I applied, or the action that would contradict a requirement.
- `ruling` is empty for the human to fill: `y` for agreement, or the kind it should be.

Three rules for the table, stated at its top: a keyword decides `requirement` with no judgement;
`?` is honest and expected on the three-way cases; I err towards `requirement`, because that error
leaves a rule where it is.

**4. Verify the audit before handing it over.** Every block the splitter finds appears exactly once
in a table. `?` count and the per-kind counts are printed in the report. No spec file changed by
this work: the shasums of the nine files are taken before step 2 and compared after step 3.

**5. Record the follow-up.** One `TODO.md` entry: iteration 11 restructures the files on the
rulings, adds the `## Context` regions, converts the reason candidates to `*Why:*` lines, and
deletes the duplicated preamble rules — each one keeping its home in the state block that enforces
it. The audit file is deleted when that iteration ends, because its rulings then live in the specs.

**6. `spec.md` — the file types and the vocabulary.** Append to the Structure group:

> 19. Two files of a spec set are reference files: the index, `README.md`, and the lexicon,
>     `glossary.md`. Every other spec file is a requirement file.
> 20. A requirement file holds requirements, `## Context` sections, `*Why:*` lines and pointer
>     lines. A pointer line names another spec file and states no rule.

A pointer is the only place a link may appear in a requirement file: `*See also:* [Title](./file.md)`,
one line, nothing else. A rule that names another spec file writes the name as a code span. This
retires the inline-link exemption, which was the last unstated one, and it makes the cross-file graph
greppable: the pointer lines are the only edges, so rule 18's reachability check becomes a lookup.

The conversion is 29 links across the seven requirement files — 13 in `workflow.md`, 8 in
`artifacts.md`, 4 in `workflow-scopes.md`, 2 in `spec.md`, 1 each in `operations.md` and
`spike-iterations.md`, and none in `commands.md`. Each one is either a pointer (becomes a
`*See also:*` line) or a rule about another file (the link becomes a code span).
> 21. A reference file holds reference entries and orientation, and no requirement and no context.

Then a `## Vocabulary` group with the three rules taken from `glossary.md`:

> 22. Every load-bearing term is defined once, in the glossary.
> 23. A spec that uses a term in another sense is a defect.
> 24. A new load-bearing term is added in the same edit that introduces it.

Add the boundary sentence: `spec.md` holds the rules about specs as artifacts; the behaviour of the
workflow stays in the behaviour files. Update the count, and add two review items: a keyword or a
`## Context` section in a reference file, and a spec file without a type line.

**7. `glossary.md` — give up the five sentences.** Delete §2, both halves of §3, the "gates are
*passed*" clause of §9 and the "which starts no turn" clause of §21, because each is now a rule in
`spec.md` or a duplicate of `commands.md`. Add `orientation`, `reference file` and
`requirement file`. Add the `> Reference.` line under the title.

**8. `README.md`.** Add nothing. It is a reference file by rule 19: §2, §3, §5 and §9 are
orientation, the two tables are reference. It already points at `spec.md`.

**9. The seven requirement files.** No edit. Rule 20 allows a requirement file to hold
requirements, `## Context` sections and `*Why:*` lines, and a pointer is none of the three, so it
cannot carry one. The pointer home is the reference side: `glossary.md` points at rules 22–24 and
`README.md` lists `spec.md` in its table. The context regions and the restructure are iteration 11.

**10. Final gate.** Every verification below, plus a re-read of `spec.md` end to end, and the audit
rows for `glossary.md` updated to show what left it.

## Descoped at close, by the human's ruling

- **The audit stops at the calibration set** — `README.md`, `artifacts.md`, `glossary.md`. The other
  six files (254 blocks) are the first step of the next iteration's shape work, not a loose end here.
- **Two follow-up iterations.** 11a is the link graph: 29 prose links become code spans or
  `*See also:*` lines, plus the 9 pointer lines and a check for a link outside a pointer line. It is
  mechanical and needs no rulings. 11b is the shape: `## Context` regions, the `*Why:*` conversions,
  the `workflow§3` duplicate, `artifacts.md` rewritten to its invariants, and the audit's remaining
  six files. It needs the human's rulings, so it goes second.
- **No pairing rule.** A pointer line is written where a reader would otherwise be stuck; rule 18
  guarantees reachability somewhere in the set. Not a requirement.
- **No change to rule 12.** A rule in a state block is valid only in that state, so a line repeated
  across state blocks is not a duplicate. Recorded in `TODO.md`.

## Verification

- **V1 — complete.** The number of rows in each table equals the number of blocks the splitter
  finds in that file, and every block id appears once.
- **V2 — the only edits are the ones named.** `spec.md`, `glossary.md`, `README.md` and the seven
  type lines. No other sentence in any file changes; the audit's shasums prove it.
- **V3 — every `?` is a question.** Each `?` row carries one yes/no question; no `?` row is left
  without one.
- **V4 — the lists are reproducible.** Each of the three extractors is recorded with its command
  line, and re-running it reproduces the list in the audit.
- **V5 — no code touched.** `npm run check` reports 202 passing; nothing under `src/` or `tests/`
  changes.
- **V6 — the mechanism is intact.** `spec.md` has twenty-four rules, rule 17 still bans the keyword
  inside `## Context`, and `glossary.md` has 35 entries, `sort`-clean.
- **V7 — the file types hold.** `README.md` and `glossary.md` contain no keyword and no
  `## Context`; no other file holds a table whose rows are paths and terms only. `grep` proves the
  first half; the second is the audit's `reference` rows.
- **V8 — the vocabulary moved, not copied.** Each of the five sentences removed from `glossary.md`
  exists in `spec.md` or nowhere; `grep` proves no requirement is stated in both.

Not verified, and reported as such: that my classification is right. That is what the audit is for,
and it is the human's ruling, not mine.
