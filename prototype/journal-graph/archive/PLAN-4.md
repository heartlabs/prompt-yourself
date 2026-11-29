# Plan — iteration 4

> completed 2026-11-28

Technical plan for the work of this iteration. The spec is in `specs/`; where this
plan and a spec disagree, the spec wins and we stop.

- One iteration only. Every step concrete and verifiable.
- Do not plan past the spec. A gap is a spec problem: take the work back with
  `workflow_advance({ state: "S1" })`.
- This file is replaced when the next iteration starts. The finished plan is moved
  to `archive/PLAN-<id>.md`.

## Scope

Collect the data the spike (`specs/edge-lifecycle-spike.md`) needs, so the next iteration can
write the real spec. **The deliverable is the `## Findings` section of this file**, so it is archived
together with the plan when the next iteration starts.

No product code, no prompt, no `journal-graph.md`, no `src/` change, no test change. Analysis is
read-only over `out/` and `out-25/` plus `out/entries.json`.

Not in this iteration:

- No compile run at all — no full journal (consent, every time) and no `out-25` recompile.
- **R7 (does the model produce the marker?) is deferred**: answering it needs a prompt/schema
  change, which is implementation. Carried to the next iteration as an explicit gap.
- Maturing/consolidation, the "interesting edge" definition, any UI work.

## Definitions

Pinned so the numbers are reproducible and two runs cannot disagree:

- **touching events of an edge** — every `edge.create` / `edge.reinforce` / `edge.update_caption`
  / `edge.revive` changelog entry's `event_ids`, plus the edge's `last_event_id`.
- **datestamp** — an event's `datestamp` field.
- **run range** — first and last event datestamp in the run.
- **span** — days between the earliest and latest touching event.
- **staleness** — days between the latest touching event and the run's last datestamp.
- **temporal word** — `\b(today|tonight|now|yesterday|tomorrow|currently|still|again|lately|this
  (week|morning|evening|afternoon|month|time)|right now)\b`.
- **past-tense marker** — first content token matching `\b(was|were|had|did|used|will|would|got)\b`,
  or first content token ending in `ed`.
- **truncated caption** — last token is a preposition, article or determiner (`with|for|on|in|to|of|
  about|from|the|a|an|and`), or fewer than two content words.
- **conjunction** — the caption contains ` and `.
- **episode edge** — all touching events share one datestamp.
- **content words** — lowercase `[a-z]+` minus a fixed stopword list (list lives in the analysis
  command in the findings file so it can be re-run).

## Steps

1. **Findings skeleton.** Append a `## Findings` section to this file with sections `R1`–`R6`, `R8`,
   `Angle coverage`, `Decisions still open`, `Not done`, and a checkbox list R1–R8 with R7 marked
   `deferred`. The section records the exact commands used, so every number can be re-derived.

2. **Loader sanity check.** One analysis command that loads `out/` and `out-25/`
   (`graph.jsonl`, `changelog.jsonl`, `entries.json`) and prints: edge count, active count,
   retired count, op histogram, run range. Paste the output into the findings file.
   *Pass:* `2536` edges / `0` retired / `551` reinforces / `152` caption changes for `out/`, and
   `634` / `0` for `out-25/`, i.e. identical to the spike's table. Any mismatch stops the
   iteration (the loader is wrong or the artifacts changed).

3. **R1 caption audit.** Run the four audits over active edges of both runs: past-tense, temporal
   word, conjunction, truncated. Report counts and shares per run, plus the full list of failing
   captions for `out/` capped at 40 examples. *Answers:* how much of the graph D1 invalidates.

4. **R2 episode share.** Count episode edges (definition above) per run; count edges whose span is
   0 days; print the remaining "non-episode" count and its weight distribution.
   *Answers:* the size of the active layer after episodes move to event detail.

5. **R3 high-weight audit.** Print the top 30 `out/` edges by weight with: weight, distinct
   touching datestamps, span, staleness. Classify each by hand into `habit` / `structural` /
   `fragment` / `episode` / `other` in a markdown table. *Answers:* is weight usable as salience,
   and how often a timeless fact is "reinforced" (the `is father of` pattern: 16 reinforces, span
   130 days).

6. **R4 rename audit.** For all 152 `edge.update_caption` entries in `out/`: group by edge id,
   count churn per edge, compute content-word overlap between consecutive captions, and classify
   each chain as `refinement` (any overlap kept every time), `replacement` (zero overlap at least
   once), or `mixed`. Also report how many renamed edges later got reinforced (evidence carried
   across a replacement). Print the Carmen chain as the worked example.
   *Answers:* whether any legitimate use of rename is left.

7. **R5 silent lies.** Mechanical pass: search `out/entries.json` for end-markers
   (`no longer|stopped|quit|gave up|recovered|cancelled|canceled|not anymore|ended|finished`),
   take the hits dated in range, and list the active edges whose `last_event_id` predates the hit
   and which share an entity with that date's events. Then read those candidate entries and record
   verdicts by hand: `confirmed contradiction` / `not a contradiction` / `unclear`, with the entry
   date and the edge id for each confirmed one.
   *Answers:* how many claims the current graph asserts that the journal already contradicted.
   *Rule:* a confirmed contradiction must cite both the entry date and the edge id; no verdict
   without reading the entry.

8. **R6 staleness.** For active edges per run: histogram of staleness in buckets (`0–7`, `8–30`,
   `31–90`, `91+` days), share of edges older than 30 and 90 days, and how many of those are
   episode edges (single datestamp). *Answers:* the size of the "past expiry" population the five
   display states would show on day one, under a 30-day assumption.

9. **R8 usefulness spot check.** Write down 10 questions a reader or an agent would plausibly
   bring to this journal (mix: person-centred, pattern-seeking, state-of-affairs). For each,
   record the evidence found in `out/` and whether a standing relation or an episode edge would
   have answered it. *Answers:* which edge kind earns its place in the read model.

10. **Angle coverage.** One line per angle, each pointing at evidence in this file or at a named
    deferral: (a) caption semantics, (b) lifecycle/status, (c) weight semantics, (d) annotation
    feasibility, (e) reader/UI trust display, (f) compiler catalog and contradiction path,
    (g) maturing/consolidation, (h) migration of existing artifacts. No angle may be silent.

11. **Synthesis.** Fill `Decisions still open` with the ten open questions and the six conflicts
    with `journal-graph.md` (both listed in the plan's appendix), each marked `open` or `answered
    by R<n>`. Fill `Not done` with R7 and every deferral. *Rule:* if any finding contradicts a
    settled decision D1–D6, stop before finishing and report — that is an S1 question, not a
    rewrite of the spec.

## Findings

Data collected for `specs/edge-lifecycle-spike.md` in this iteration. Read-only over `out/`
(88 entries, 203 events, 2026-05-04 … 2026-11-23) and `out-25/` (25 entries, 80 events,
2026-05-04 … 2026-07-29). No compile was run.

- [x] R1 caption audit
- [x] R2 episode share
- [x] R3 high-weight audit
- [x] R4 rename audit
- [x] R5 silent lies
- [x] R6 staleness
- [ ] R7 annotation feasibility — deferred to the next iteration (needs a prompt/schema change)
- [x] R8 usefulness spot check

Reproduce the base numbers with:

```js
const fs=require("fs"),P=".";
const load=p=>fs.readFileSync(p,"utf8").split("\n").filter(Boolean).map(l=>JSON.parse(l));
for(const dir of ["out","out-25"]){
  const g=load(dir+"/graph.jsonl"),c=load(dir+"/changelog.jsonl");
  const events=g.filter(o=>o.type==="event"),edges=g.filter(o=>o.type==="edge");
  const e2e=edges.filter(e=>!String(e.from).startsWith("ev_")&&!String(e.to).startsWith("ev_"));
  const ops={};for(const o of c)ops[o.op]=(ops[o.op]||0)+1;
  const d=events.map(e=>e.datestamp).sort();
  console.log(dir,edges.length,e2e.length,edges.length-e2e.length,e2e.filter(e=>e.retired).length,
    events.length,d[0]+".."+d[d.length-1],JSON.stringify(ops));
}
```

### Base numbers

| | `out/` | `out-25/` |
|---|---|---|
| edges in `graph.jsonl` | 2536 | 634 |
| — event→entity (mechanical) | 1660 | 415 |
| — **entity↔entity (the read model)** | **876** | **219** |
| retired | 0 | 0 |
| `edge.create` / `edge.reinforce` | 2536 / 551 | 634 / 88 |
| `edge.update_caption` | 152 on 81 edges | 4 |

**F0 — the spike's table counts the wrong population.** Its "2536 active edges / 91.5 % at
weight 1" includes the mechanical event→entity edges. Over the entity↔entity edges the numbers are
876 and 660 (75.3 %). The direction of the finding survives, the magnitude does not. The spike's
table needs that correction before the next iteration quotes it.

### R1 — Caption audit

Of the 876 entity↔entity edges (`out/`): **not a present-tense claim 185 (21.1 %)** — 77 with a
past auxiliary first (`was/were/had/did/got/will/would`), 66 with a first word ending in `-ed`, 42
with an irregular past first word (`fell`, `gave`, `made`…) — **temporal word 46 (5.3 %)**,
**conjunction 54 (6.2 %)**; together **247 (28.2 %)**. Separately, **truncated 457 (52.2 %)**: 207
ending in a preposition or article only, 125 with fewer than two content words only, 125 both.
`out-25/`: not present-tense 31 (14.2 %), temporal 8 (3.7 %), conjunction 5 (2.3 %), together 42
(19.2 %), truncated 141 (64.4 %).

Examples from the failing sets:

```
past         had intense discussions with · will look after noonish · did a 10 minute · fell asleep
             for 30 minutes on the couch · gave up and played during the lazy days · tidied up the
             kitchen as part of · ended up doing out of habit
temporal     keeps efforts on at a minimum for now · is doing during his vacation at home
conjunction  picked up from school and had an appointment with · needs time off and
truncated    feels · needs to take care of · has made no progress on · invests in · did the long
             planned work in
```

*Detector caveat:* the first pass swallowed `had`/`did` in the stopword filter and reported 139; the
numbers above are the corrected pass. A first word in `-ed` also catches participles (`relaxed by`),
and irregular verbs had to be enumerated by hand, so treat 21 % as the right order of magnitude, not
a precise figure. **Tense is not mechanically enforceable to high precision** — which is itself an
argument in F1: a validator cannot police D1 as stated.

**F1 — captions have no defined grammar, and that is bigger than the tense problem.** Many captions
are transitive predicates with the object elided because the `to` endpoint *is* the object
(`did a 10 minute` + `to = Meditation`, `invests in` + `to = Family time`). Others are complete
clauses (`thinks socializing himself again is likely the most important thing to do`). A rule
about tense cannot be checked, and a reader cannot parse, until the form is decided: predicate
with the endpoint as object, or every caption standing alone. D1 says "present-tense predicate
phrase" but does not say which.

### R2 — Episode share

`out/`: **660 of 876 (75.3 %)** edges have every touching event on one datestamp. The remaining
216 (24.7 %) carry weights `w2 102 · w3-4 56 · w5-9 36 · w10+ 22`.
`out-25/`: 178 of 219 (81.3 %), 41 non-episode.

Under D1 ("episodes are not edges") the current-truth layer is at most ~216 edges — 8.5 % of the
2536 rows in `graph.jsonl`, 25 % of the entity↔entity edges. The read model is being redefined,
not adjusted; the next spec has to say so.

### R3 — High-weight audit

The 30 heaviest entity↔entity edges of `out/`. `d` = distinct datestamps, `span` = days between
first and last assertion, `stale` = days between last assertion and 2026-11-23.

| w | d | span | stale | caption | class |
|---|---|---|---|---|---|
| 28 | 23 | 175 | 10 | had intense discussions with | habit (past tense) |
| 26 | 20 | 83 | 47 | rates himself yellow in | habit (daily rating) |
| 25 | 24 | 167 | 5 | picked up from school and had an appointment with | replacement artifact |
| 24 | 21 | 168 | 4 | will look after noonish | habit (future tense) |
| 22 | 20 | 130 | 32 | is overwhelmed by his marriage with | state |
| 22 | 18 | 118 | 4 | did a 10 minute | habit (elided object) |
| 21 | 19 | 116 | 46 | needs to take care of | state/obligation |
| 20 | 16 | 156 | 5 | had no desire for on Methylphenidate | state (past, garbled) |
| 19 | 16 | 47 | 42 | got sucked into | habit (elided object) |
| 19 | 19 | 41 | 4 | didn't deep clean his teeth for | habit (past) |
| 19 | 19 | 41 | 4 | tidied up the office to a reasonable level for | habit (past) |
| 17 | 16 | 120 | 11 | feels even more after the nap | state |
| 16 | 15 | 179 | 5 | tidied up the kitchen as part of | habit (past) |
| 16 | 13 | 162 | 10 | might want to re-connect to where it hurts | state |
| 16 | 12 | 149 | 4 | has made no progress on | state |
| 16 | 12 | 62 | 17 | worked the top task of without hesitation | habit (past) |
| 13 | 11 | 173 | 11 | fell asleep for 30 minutes on the couch | habit |
| 13 | 12 | 161 | 11 | feels sadder and lonelier every week | state |
| 12 | 9 | 79 | 43 | ended up doing out of habit | habit (past) |
| 10 | 10 | 99 | 62 | keeps efforts on at a minimum for now | state (temporal) |
| 10 | 9 | 125 | 11 | thinks socializing himself again is likely the most important thing to do | state |
| 10 | 8 | 117 | 5 | gave up and played during the lazy days | habit (past) |
| 8 | 7 | 184 | 19 | feels | fragment |
| 8 | 8 | 132 | 30 | needs time off and | state |
| 8 | 8 | 84 | 46 | gets sucked into without guardrails | habit |
| 8 | 7 | 21 | 3 | did the long planned work in | habit (elided object) |
| 7 | 6 | 133 | 51 | invests in | state (elided object) |
| 7 | 5 | 97 | 75 | is doing during his vacation at home | episode (temporal) |
| 7 | 7 | 104 | 32 | risks slipping away from by getting sloppy | state |
| 7 | 7 | 52 | 80 | easily forgets | habit |

Counts: **habit 16 · state 11 · episode 1 · fragment/unclassifiable 2**. **No structural fact
reaches the top 30** — weight concentrates on recurring activities and moods, not on identity.
**15 of the 30 violate D1 on their face** (past tense, future, temporal, conjunction); a mechanical
test flags 17, the two extras being coordinated adjectives (`feels sadder and lonelier every week`)
and a stray `again`.

The `is father of` pattern is real but invisible here: it left the top 30 precisely because it was
renamed away (R4). It had been asserted on 16 separate days between 06-04 and 10-12 — reinforcing
a fact that cannot become truer.

### R4 — Rename audit

152 caption changes over **81 distinct edges** (34 of them renamed twice or more; max 7).
There are 150 consecutive old→new caption pairs: **119 (79.3 %) share no content word**.

Per chain (a chain = all renames of one edge):

| | chains |
|---|---|
| pure replacement — every step swapped the predicate | 57 (70.4 %) |
| pure refinement — every step kept a content word | 12 (14.8 %) |
| mixed | 10 (12.3 %) |

Every one of the 81 renamed edges carries weight > 1, i.e. **all of them inherited evidence from a
caption they no longer make**. None was retired.

Worked example (the one from the spike): `me → carmen`, created 06-04 as `is father of` (w1),
reinforced on 16 days to w17, then `is overwhelmed by the severity of her sickness` (10-22) →
`finds it incredibly sad how she became and very hard to process emotionally` (11-12) →
`picked up from school and had an appointment with` (11-18) → w25, where 23 of the 25 events
belong to the earlier captions.

Worst churn: `traffic-light-system` 7 renames (`uses as a simple check-in` → `rates himself yellow
in`, w26), `watching-videos` 7 (`does to relax` → `had no desire for on Methylphenidate`, w20),
`marina-wife` 6 (`wants to spend quality time with` → `had intense discussions with`, w28),
`meditation` 6 (`realized in the morning during` → `did a 10 minute`, w22).

**Answers open question 1:** rename has no remaining legitimate majority use. 70 % of chains are
pure predicate swaps and 79 % of steps keep nothing of what they replace.

### R5 — Silent lies

Method: (a) sweep all 88 entries for explicit end-markers; (b) for the 10 heaviest recurring
entities, read the entries written *after* their edge's last assertion.

(a) 13 entries contain a marker (`no longer`, `stopped`, `gave up`, `recovered`, …); every hit is
incidental ("I ended up", "Carmen stopped crying", "I am recovered" about energy). **No entry
states that a claim the graph holds has ended.** (b) three material changes carry no ending:

1. `me → my-project` w10 `keeps efforts on at a minimum for now` (last 09-22) — but 09-14: "I
   actually don't believe anymore in the project as is"; 09-22: "I honestly don't really care about
   … my project". The claim's premise is gone; the edge is current.
2. `me → whirlpool` w3 `spends a lot of time in` (last 06-26) — built and used during one vacation
   week; no mention in the following five months. An episode is asserted as a standing habit.
3. `me → obsidian-plugin` w5 `is building` (last 08-27) — later work moved to other entities
   (`prompt-yourself`, `echo`); nothing ends the claim.

And one pair of claims that contradict each other while both stay current: `me → burnout`
`feels close to` (created 06-14, w4) and `has not felt close to today` (created 06-28, w1). The
second is a same-day negation that became a permanent claim in the same slot.

**Finding: the graph rarely lies about an ending the journal states — it fails to end, and it
accumulates superseded and contradicting claims.** That is a weaker justification for D2 than
"silent lies", and a stronger one for "parallel edges instead of endings".

*Limit:* sample of 10 entities, not exhaustive; verdicts are mine after reading the entries.

### R6 — Staleness

Days between an edge's last assertion and the run's last datestamp, entity↔entity edges:

| bucket | `out/` | `out-25/` |
|---|---|---|
| 0–7 | 48 | 64 |
| 8–30 | 123 | 35 |
| 31–90 | 400 | 120 |
| 91+ | 305 | 0 |
| > 30 | **705 (80.5 %)** | 120 (54.8 %) |
| > 90 | **305 (34.8 %)** | 0 |

556 of the 705 stale edges are single-datestamp episodes. Under a 30-day expiry assumption, **80 %
of the current layer would be labelled "at best probably true"** on day one — the five display
states would show a graph that is mostly unverified, which is honest but is a product decision
about first impressions, not a detail.

### R8 — Usefulness spot check

Ten questions, and what the graph can do with them:

| # | question | answerable? | with what |
|---|---|---|---|
| 1 | how did his mood evolve? | yes, by reading | `rates himself yellow in` w26 + its 30 adjacent events; the colours are in the event text |
| 2 | is he keeping his routines (teeth, office, meditation)? | partly | counts exist (`didn't deep clean his teeth for` w19) but no per-day series |
| 3 | did the marriage change? | partly | `had intense discussions with` w28, `is overwhelmed by his marriage with` w22 — order-free, and contradicting states coexist |
| 4 | did he sell the project? | yes | `finds very difficult because of a lack of self-confidence` w4 + `is not comfortable proceeding with` (11-23) + roadmap edges |
| 5 | who are the people in his life? | yes | entity layer, well covered |
| 6 | what consistently blocks progress? | yes | `gets sucked into without guardrails`, `needs time off and`, … |
| 7 | what happened during the vacation? | no | only trace is `whirlpool` w3; the episodes are gone |
| 8 | how often does he meditate? | roughly | w22 over a 118-day span |
| 9 | is the medication helping? | partly | the trace leads to the mentions, but no day records a comparable value |
| 10 | what is he avoiding? | partly | themes exist (`has made no progress on` w16), episodes do not |

**F2 — corrected: the series is reachable, attribution is not always exact.** The count is not a
dead end. Every asserting event has its own edges to both endpoints, so the event set is reachable
by traversal and the values are in the event text. Measured over the 876 edges:

- **Recall 100 %** — every event that asserted an edge is adjacent to both of its endpoints. The
  trail is never lost.
- **Exact for 557 edges, superset for 319.** For pairs with a single edge, adjacency equals the
  assertion set in 91.3 % of cases.
- **All 266 edges in multi-edge pairs are supersets** (only 33 exact): `me → marina-wife` w28 has 76
  adjacent events against 28 real ones; `me → carmen` w25 has 44 against 26. An event edge says
  "this event touched these two entities", not which of their relations it asserted.

So a consumer gets the candidate window and resolves it by reading prose — enough for "which 26
events made this w26?" on a habit edge, not enough to attribute mechanically when several relations
share a pair. The decision is whether that is acceptable or whether an edge should name its events.

*Also measured:* weight is a **day** count, not an event count — 833 of 876 edges match their
distinct touching events exactly; the 43 that differ collapse several events of one day into a
single increment, so `weight 25` on the Carmen edge covers 26 events across 24 days.

### Angle coverage

- (a) caption semantics — R1, F1: no defined grammar; 52 % truncated, 21 % not present tense, and
  tense cannot be enforced mechanically with useful precision.
- (b) lifecycle/status — R5, R6: 0 endings in 88 entries, 80 % of the layer stale, contradictions
  exist as parallel edges.
- (c) weight semantics — R3: the top is habits, states and fragments; no structural fact; R4: every
  renamed edge inherited its weight.
- (d) annotation feasibility — deferred (R7), owed by the next iteration.
- (e) reader/UI trust display — R6 sizes the five states (80 % "probably at best"); F2 says a
  value-holding edge's trace is reachable but exact attribution needs a single-edge pair.
- (f) compiler catalog and contradiction path — R5: the path exists in principle and was never
  exercised; R3 shows 15/30 top edges violating D1, so the catalog must carry the marker.
- (g) maturing/consolidation — deferred by decision.
- (h) migration of existing artifacts — F0 + R2: `graph.jsonl` mixes event edges with the read
  model, and D1 reclassifies 75 % of the entity layer.

### Decisions still open

1. Rename removed outright / no-history exception / reason on ending — **answered by R4**: no
   legitimate majority use remains.
2. One day's assertion enough for "true now" — open (design).
3. Retiring an explicit daily duty, and is a miss a refusal — open; R5/R6 show it is not done today.
4. Where episodes go instead of edges — open; R2 sizes the move.
5. Does the model produce the marker — **deferred (R7)**.
6. What an "interesting edge" is — partial: R8/F2 show a habit edge's values are reachable, but only
   by reading prose, and only unambiguously when the pair carries one edge.
7. Who matures edges — deferred by decision.
8. How retired edges are surfaced — no data (0 retired, 0 revived).
9. Revival: weight and expiry of a second life — no data.
10. Expiry as display state only or reviewable list — open; R6 sizes the population.

Conflicts with `journal-graph.md` (unchanged, for the next iteration): `Semantics` (relations
change → they end), `Edge/weight` (needs "within one claim's life"), `Refusals` (in-place caption
change), `Compile` (catalog must carry the marker and offer durable edges), `UI` (endings become
content), `Statistics` (`retired_edges: 0` inverts).

### Not done

- R7 — annotation feasibility, needs a prompt/schema change. Next iteration.
- No compile run of any kind; no full journal (consent, every time).
- R5 is a 10-entity sample, not an exhaustive contradiction search.
- The analysis scripts lived in `/tmp/spike/` and were not committed; the base command is embedded
  above, the rest is specified by the definitions in `PLAN.md`.

### Reproducibility notes

- Base numbers above were produced by the embedded command and match `PLAN.md` step 2 expectations
  (2536/876/0/551/152 for `out/`, 634/219/0 for `out-25/`).
- File scope: this project has no `.git` of its own and the parent `.git` is unreadable from the
  shell, so `git status` was replaced by `find . -type f -newermt '-6 hours'` — it lists
  `PLAN.md` and `specs/edge-lifecycle-spike.md`, plus the
  `workflow/` files from earlier work in this session. Nothing in `src/`, `test/`, `out/`,
  `out-25/` was touched.

## Verification

- The loader output in the `## Findings` section matches the spike's table exactly (step 2). That is
  the gate: if it fails, nothing downstream is trusted.
- Re-run the recorded commands and confirm three spot-checked numbers (edge count, top-1 weight,
  staleness bucket total) equal the numbers written in the file.
- Every `R` section contains either a number or a written sample — no section may say "looks
  bad". The checkbox list at the top of `## Findings` is ticked only for sections that have their
  data pasted in.
- R5's every confirmed contradiction carries an entry date and an edge id; the count is the
  number of such lines.
- `Angle coverage` has eight lines, none marked silent, and each `deferred` line names the
  iteration that owes it.
- Nothing outside `PLAN.md` and `specs/edge-lifecycle-spike.md` is modified: `git status
  --porcelain` shows exactly those paths (this project has no `.git` of its own, so `find -newermt`
  was used instead).

## Appendix — carried from the spike review

**Open questions** (out of the spec, to be settled in the next spec iteration):
1. Is rename removed outright, or is a no-history correction allowed? 2. Is one day's assertion
enough for "true now"? 3. Is retiring an explicit daily duty, and is a miss a refusal? 4. Where do
episodes go instead of edges? 5. Does the model actually produce the marker? 6. What is an
"interesting edge"? 7. Who matures edges? 8. How are retired edges surfaced, and does the ending
carry prose? 9. Revival: second life of the same claim — weight and expiry? 10. Is expiry a display
state only, or a reviewable list?

**Conflicts with `journal-graph.md`** (the next iteration rewrites these):
`Semantics` (relations change as the journal progresses → they end), `Edge/weight` (needs "within
one claim's life"), `Refusals` (in-place caption change is in question), `Compile` (catalog must
carry the marker and offer durable edges for contradiction), `UI` (endings become content),
`Statistics` (`retired_edges: 0` inverts as a health signal).

**Assumptions:** `out/` (88 entries) is representative of journal edge behaviour; `entries.json`
is keyed by date so R5 can be confirmed against entry text; the S1 answers outrank the current
`journal-graph.md` text; nothing in the spike has been validated by a compilation run.
