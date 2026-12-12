---
name: spec-review
description: Review a spec set against its own spec of specs (spec.md) for rule adherence, cross-file consistency and other flaws, and triage every finding as an obvious fix, an educated guess or truly ambiguous. Use when asked to review, audit, lint or sanity-check specs, after a batch of spec edits, or before implementing from a spec set.
---

# Spec review

Find every defect in a spec set before anyone builds from it, and sort the findings so the
human spends attention only where a decision is needed.

## Ground rules

- **spec.md is the only source of the rules.** Read it in full at the start of every review.
  This skill never restates a rule, so a rule that changed, appeared or vanished needs no skill
  edit. When this file and spec.md disagree, spec.md wins.
- **Cite a rule by number and its first words** ("rule 9, 'No sentence over…'"). Numbers shift
  when rules are added; the words show which rule you meant.
- **The probe reports facts, you judge them.** A probe hit is a candidate until you have read the
  sentence in context against the current rule.
- **Harness-neutral.** Nothing here depends on one agent harness; use the harness's own read,
  search and shell tools for each step.
- **Reviewing is read-only.** Edit a spec only when the human asked for fixes and the session may
  edit specs. If a workflow governs the session, its current state decides; otherwise report only.
- Review the specs as text. Code, plans and tests are out of scope unless the human says otherwise.

## Procedure

### 1. Locate and date the set
The spec set is the folder holding `spec.md` and the README that links every file. Record the
commit (`git log -1 --format='%h %ci'`) so the report says which version it judged.

### 2. Build the rule inventory from spec.md
Make a working list (not part of the report) with one line per rule:

| id | first words | binds (files / section kinds) | check by |
|---|---|---|---|

- Include unnumbered rules too: definitions, keyword semantics, editing rules.
- "binds" comes from spec.md itself: group headings, `About` lines, "these rules bind…".
- "check by" is `probe:<name>`, `reading` or `cross-file`. A rule can need several.
- Note what changed since the last review if you know it; changed rules deserve a first look.

### 3. Run the probe
```bash
node <skill-dir>/scripts/probe.mjs <spec-dir> > /tmp/spec-probe.txt
```
- `<skill-dir>` is the folder holding this file. Every harness (pi, Claude Code, Codex, others)
  tells you where it loaded the skill from; resolve the path from there. Without a shell, skip the
  probe and do its checks by reading.
- Node 18+, no dependencies. `--only name1,name2` limits output; `--help` lists flags.
- Check the `params` block first. Each value says which spec.md line it came from. A value marked
  `NOT FOUND`, or one that no longer matches the rule, gets passed by flag on a rerun.
- Map each probe to the rule it serves by reading the rule, not by the probe's name.
- Probes: params, files (links, reachability), outline (section kinds), sentences (length),
  keywords, why, pointers, emphasis, escape, tense, passive, pronouns, condition (order),
  glossary, rule-refs (what each cited number points at today), markdown (list structure that
  breaks rendering, whitespace, long lines), duplicates (near-identical sentences).

### 4. Read every file, in README order, end to end
Hold the inventory beside you. For each sentence of a requirement section ask, in this order:
who acts (named, active voice), what binds (keyword level, or none and why), when (condition
first), one rule or two, every pronoun resolvable inside the sentence, every term in its glossary
sense, tense. For each non-requirement section: does any sentence state or imply a requirement?

### 5. Cross-file pass
Most real defects live between files. Do each of these explicitly:

- **Vocabulary table.** For each glossary term, list every sense the set uses it in. For each
  concept, list every word the set uses for it. Two senses or two words is a finding. Check the
  most common nouns hardest (state, scope, spec, section, message, test, session).
- **Definitions vs use.** Glossary definition vs how files use the term; the glossary's link
  column vs the file that actually holds the rules; terms defined after first use; nouns a rule
  depends on that no definition covers; glossary rows nothing uses.
- **One home per fact.** Walk the probe's `duplicates` list and the README's ownership table.
- **Contradictions.** Test every "every / only / never / always / exactly" against the
  exceptions stated elsewhere (special states, modes, other actors).
- **Outcome matrix**, if the set specifies events or commands: rows are inputs (events, commands,
  tool calls with bad arguments, interrupts), columns are states or modes. Every cell needs a
  stated outcome in the words spec.md prescribes. An empty cell is a finding, unless a stated
  default covers it.
- **Whose X?** For each rule about "the X" (the open item, the plan, the file), ask what happens
  when another actor holds an X at the same time.
- **Self-adherence.** spec.md is usually a requirement file of its own set: review it by its own
  rules like any other file.
- **Rendering.** For every `markdown` probe hit, confirm with a CommonMark renderer when one is
  available (for example the `markdown-it-py` package); GitHub follows the same list rules.

### 6. Triage each finding
| category | test | action |
|---|---|---|
| Obvious fix | You can state what the human meant with confidence, and the fix leaves that meaning unchanged. | Give the fix. |
| Educated guess | Several readings exist, and one is much more likely. | State the likely reading, the alternative, and the fix. |
| Truly ambiguous | You cannot tell what the human meant. | Ask the question, list the options and what each one changes. |

Sort truly ambiguous items by impact: what would block or mislead implementation first. Where
spec.md says what an agent does with a meaning-preserving vs. a meaning-changing defect, the first
category is the meaning-preserving kind; the other two need the human.

### 7. Verify before reporting
- Re-open every cited line. Quote at most a few words, exactly.
- Drop a finding that rests on a misread, on a rule spec.md no longer has, or on a probe artefact.
- If any spec file changed while you worked, restart from step 2 for that file.

### 8. Report
```markdown
Reviewed <set path> at <commit>, <n> files. Assumptions: <one line>.

<2–4 sentences: overall state, where defects cluster.>

## Truly ambiguous            (most important first)
1. **<question>** — <file:line>. Options: (a) … (b) …. Changes: ….

## Educated guesses
- **<finding>** (<rule id>) — <file:line>. Likely: …. Alternative: …. Fix: ….

## Obvious fixes              (grouped by theme, each with file:line list)
- **<theme>** (<rule id>): <file:line>, <file:line> → <fix>.

## Proposed changes to spec.md   (only when asked)
### Clear wins
### Minor improvements
```
Group mechanical repeats (e.g. eight condition-order cases) into one bullet with all locations.
Keep each finding to one or two lines. Put the ambiguous items first: they are what the human
has to act on.

## Pitfalls seen in practice

- A wrapped sentence spans lines and one line can hold several sentences: count sentences, not
  lines.
- A sub-list indented two spaces under `2.` (which needs three) ends the numbered list on GitHub.
  Later numbered items can collapse into one paragraph.
- Text in a requirement section is binding by default. An explanation after a colon, an example
  or a quoted banner turns into a rule unless spec.md says otherwise.
- Glossary rows rot: unused terms, link columns pointing at the wrong file, definitions that
  restate or contradict the rule they summarise.
- A core term reused as plain English is the most common second sense: "state of running
  processes", "out of scope", "the spec" meaning the whole set.
- "The X" rules break when two actors each hold an X; walk the multi-session cases.
- Probe candidates include false positives: participles used as adjectives, idioms ("at will"),
  quoted counter-examples inside spec.md.

## Maintaining this skill

- When spec.md gains a rule a pattern can check, add a probe that prints facts, and read its
  parameter from spec.md (see `param()` in `scripts/probe.mjs`) instead of hard-coding it.
- Do not copy rule text, rule numbers or project terms into this file.
- Add a pitfall only after it caused a missed or false finding in a real review.
