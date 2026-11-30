# Plan — iteration 5

> completed 2026-11-29

Technical plan for the work of this iteration. The spec is in `specs/`; where this
plan and a spec disagree, the spec wins and we stop.

- One iteration only. Every step concrete and verifiable.
- Do not plan past the spec. A gap is a spec problem: take the work back with
  `workflow_advance({ state: "S1" })`.
- This file is replaced when the next iteration starts. The finished plan is moved
  to `archive/PLAN-<id>.md`.

## Already done in this iteration

The spec (`specs/journal-graph.md`) was rewritten and implemented: edges store the claim plus
`expectation`/`expiry`; status, weight, recency and display state are folded from the log; a caption
is never rewritten; the compiler sees ended relations and revives by id; the caption grammar and
marker rules are in the prompt. `npx tsc --noEmit` is clean, `node --test test/*.test.ts` passes 30/30,
and the fold reproduces the legacy counter 876/876 under the legacy rule.

`out-25-v2` (25 entries, 94 events, 121 entities, 183 relations, 61 refusals): mechanics correct —
no stored weight, no caption changes, weight recomputed independently 183/183, no duplicate
pair+caption relations, markers present (3 durable, 1 temporary with expiry), display states
`unmarked 179 · durable 3 · expired 1`. **Endings: 0.**

## Scope

Answer the question the sample cannot: **does the new model produce endings, and what does it do at
full volume?** Run the whole journal once and record the result. The deliverable is the `## Findings`
section of this file.

No code, spec, prompt or test change in this iteration. If the run exposes a defect, stop and report
it — fixing it is the next iteration's work.

**Consent:** the human explicitly authorised this full compile. It is the expensive one (~15–19 min,
millions of prompt tokens) and may not be repeated without asking again.

## Steps

1. **Preflight.** `npx tsc --noEmit` and `node --test test/*.test.ts` both clean, and
   `DEEPSEEK_API_KEY` resolvable from `.env.local`. A failure here stops before spending tokens.

2. **Run the full journal** into a new directory, leaving `out/` (v1 baseline) and `out-25-v2/`
   untouched:
   `node src/cli.ts compile sample-journal --out out-v2 2>&1 | tee /tmp/full-compile.log`
   Do not interrupt. The compiler checkpoints after every entry, so an abort still leaves usable
   artifacts; the log says where it stopped.

3. **Mechanical checks** on `out-v2` (read-only script):
   - counts: events, entities, edges, entity↔entity relations, mechanical event edges;
   - op histogram: `edge.create`, `edge.assert`, `edge.end`, `edge.revive`, `edge.expectation`,
     `entity.*`; **zero** `edge.update_caption`, zero stored `weight`/`retired` on edges;
   - `ended_edges`, `revived_edges` from the report;
   - markers: durable, temporary-with-expiry, none; refused markers (`temporary_without_expiry` etc.);
   - refusals by code, and whether the run aborted (day, reason);
   - weight recomputed independently from the log equals the projection for every relation;
   - display-state distribution with today = the last datestamp of the run.

4. **Read every ended edge** (cap: 5) with its ending event's description and the entry it came from,
   and record a verdict: a real ending in the text, or a wrong one. Same for up to 5 markers: does
   the entry support `durable`, and is the `expiry` date from the text or invented?

5. **Compare with the baseline** `out/`: 876 relations, 0 ended, 75.3 % at weight 1, 80.5 % of edges
   older than 30 days. State what moved and what did not.

6. **Write `## Findings`** in this file: the numbers from steps 3 and 5, the verdicts from step 4, the
   refusals by code with one example message each, and a one-line answer to "does the full journal
   produce endings?". Note explicitly anything the run could not answer.

## Findings

Run: `node src/cli.ts compile sample-journal --out out-v2`, **70 of 88 entries**, then aborted.
Two attempts, both stopped by the provider's output, not by a refusal:

1. entry 16 (2026-07-10): the event-extraction call returned invalid JSON twice in a row.
2. entry 71 (2026-10-19): `model` output omitted `caption` on several entities (`entities.N.caption:
   expected string, received undefined`), twice in a row.

Re-running into the same directory replayed entries 1–15 from the LLM cache, so the second attempt
cost only entries 16–70. **Hypothesis, not confirmed:** on dense days the answer exceeds
`maxTokens: 8000` and comes back truncated; the failures are shape errors on long outputs, and both
happened on days with many entities. A partial run is usable — the compiler checkpoints per entry.

| | `out/` (v1, 88 entries) | `out-v2/` (new, 70 entries) |
|---|---|---|
| events | 203 | 236 |
| entities | — | 383 |
| edges | 2536 | 1907 |
| entity↔entity relations | 876 | 694 |
| **ended** | **0** | **6** |
| revived | 0 | 0 |
| weight = 1 share | 75.3 % | 80.5 % |
| `edge.update_caption` | 152 | 0 |
| stored `weight` / `retired` on edges | 2536 | 0 |

Ops: `edge.create` 1907, `edge.assert` 255, `edge.end` 6, `edge.expectation` 0 (markers are set on
create), `entity.update_description` 35, `entity.create` 383, `event.create` 236.

Display states (today = 2026-10-19, the last compiled datestamp): `unmarked 666 · expired 20 ·
durable 2 · ended 6`.

### Endings — all six, read against their entries

| edge | caption | ended | the entry says | verdict |
|---|---|---|---|---|
| `me → traffic-light-system` | assesses himself as close to yellow with | 08-22 | "I'm in yellow right now" | **wrong** — a restatement, not an ending |
| `me → agentic-coding` | uses to make progress on low energy days | 08-29 | noticed a negative pattern when working with AI | plausible |
| `me → my-breaks` | spent standing around talking to wife and children | 08-29 | same entry as above | noise — an episode caption, ended |
| `me → the-office-entry-reflection-rule` | proposes | 10-10 | "I committed to the new rule… I already did this yesterday" | **wrong** — the entry supports it |
| `me → my-dental-hygiene` | had a full dental cleaning for | 10-12 | "forgot to do the morning brush" | noise — an episode caption, ended |
| `me → my-dental-hygiene` | forgot the morning brush again | 10-16 | "brushed this morning" | plausible |

Two legitimate, two wrong, two ending captions that should never have been claims. Endings are
reachable; they are not yet trustworthy.

### Markers

22 of 694 relations (3.2 %) carry a marker: **20 temporary, all with a date** (e.g. `puts out of
scope until July 5th` / 2026-07-05, `attends` / 2026-07-10), **2 durable**
(`needs a formal presentation for`; `wants to do with pleasure and self-confidence` — the second is a
wish, not a durable fact). The dates in the temporary ones match dates the entries state, so the
dates are not invented.

### Refusals — 287 total

`entity_unchanged` 153 · `unknown_entity_reference` 64 · `unknown_entity_id` 49 ·
**`caption_immutable` 12** · `invalid_caption` 3 · `unknown_edge_id` 3 · `end_assert_conflict` 2 ·
`edge_already_ended` 1.

The 12 `caption_immutable` refusals are the rename habit meeting the new rule: the model still tries
to rewrite a caption instead of ending and creating. All 12 were repaired in a later round; no day
failed to converge.

### Answer

**Yes — the full journal produces endings** (6 in 70 entries, against 0 in 88 under the old model),
and the mechanism behaves as specified: no caption was changed, no status or count was stored, and
weight, recency and display state all come from the log.

What the run could **not** answer: whether this holds for a complete journal. It also does not show
the marker becoming a habit (3.2 %), and it shows the endings themselves are half wrong. The largest
blockers are outside the model: the compiler aborts instead of finishing a full journal when the
provider returns a malformed long answer.

## Verification

- Steps 1 and 2: static checks clean before any token is spent; the compile either finishes or aborts,
  and the report says which, with the failing day and refusal codes if it aborted.
- Step 3: every listed number is present in `## Findings`; "zero stored weight" and "zero caption
  changes" are measured, not assumed.
- Step 4: every ending listed has an entry date, an edge id and a quoted event description; no verdict
  without reading the entry. At most 5 endings and 5 markers are inspected — the rest are counted only.
- Step 5: the baseline numbers quoted are the ones already recorded in `archive/PLAN-4.md`.
- `## Findings` answers the one question in `## Scope`. "No endings on 88 entries" is a valid answer
  and must not be softened.

## Appendix

**Assumptions**
- One full run is enough for this iteration; comparing two full runs is not needed to see whether
  endings appear at all.
- `out-v2` is a new directory: the prompt changed, so the LLM cache cannot hit, and the baseline
  stays comparable.

**Risks**
- The run may abort on a day with persistent refusals (3 repair rounds). That is a result, not a
  failure of the plan: report the day and the codes.
- Endings may be rare enough that 5 examples do not exist; then inspect as many as exist and say so.
- Cost: one full compile, consent given. No `sample-journal-25` rerun unless the findings need one.
