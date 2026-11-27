# Plan — hard-fail mutation API, edge identity, weight/recency

Requirements: `SPEC.md`. Workflow and working rules: `AGENTS.md`. This plan is written to be executed in a fresh session: it records what already exists, what is half-done in the working tree, and the order to finish it in.

## State of the world

Working: scan → whole-journal survey (strategy + dates) → per-day events → per-day mutation batch (validate → apply, refusals, up to 3 repair rounds) → compiler-owned `builds` edges → graph.jsonl / changelog.jsonl / entries.json / strategy.json / dates.json / compile-report.json; eval harness (`npm run eval`); UI (search, 1-hop graph with relation-recency sort + 15-per-page pagination, hide-events toggle, details with weight/last, breadcrumbs, browser back, stats page with revived relationships and refusal summary).

Artifacts and corpora:

| path | what |
| --- | --- |
| `sample-journal/` | full journal, 88 dated entries — **never compile without explicit consent** |
| `sample-journal-25/` | first 25 chronological entries — the only iteration corpus |
| `out-25/` | last successful compile (25 entries), **reflects this iteration** |
| `out/`, `out-v1/` | older full-journal runs, historical only |
| `test/` | 27 node:test cases; all pass |

### Done in this session

Tasks 1–8 below are implemented. The pre-existing in-flight half-work was replaced by the validate → apply design, so the earlier `warnings`-based `apply.ts` no longer exists.

- `src/compile/apply.ts` — sequential classify+apply against a store clone, refusal codes, identity rules, weight/recency, id-only retirement, `deriveBuildsEdges`.
- `src/compile/model.ts` — two-schema behaviour via `description` optional; `retire_edges` id-only; `planRepair`.
- `src/compile/prompts.ts` — catalog without `builds`, identity/weight/refusal rules, dedicated repair prompt.
- `src/compile/index.ts` — repair loop (max 3 rounds, does not touch the retry budget), catalog filtering, per-day report, builds derived only after a clean day.
- `src/compile/report.ts`, `src/cli.ts`, `src/eval/metrics.ts` — refusals/rounds/weights/revivals instead of warnings.
- `ui/types.ts`, `ui/App.tsx`, `ui/Graph.tsx`, `ui/Details.tsx`, `ui/Stats.tsx` — `weight`/`last_event_id`, relation-recency sort, weight+last in details, revived-relationships table, refusal/repair summary.
- `test/apply.test.ts` — rewritten for the new API (27 cases), including a regression test that a refused mutation does not consume its target for a later mutation in the same batch.

Deviations from the original task text, all deliberate:

- `entity_unchanged` is a refusal, not an accepted outcome (it is a non-mutation).
- Duplicate mutations targeting the same entity/edge in one batch are refused (`batch_conflict`), not folded into one touch; `edge_unchanged` covers a restatement whose events already counted today.
- Weight counts distinct `(edge, event)` pairs per day, so a retire/revive using an event that already touched the edge does not add +1. `weight` means "how many events touched this relationship", not "how many mutations".
- `event_event_edge` is not a separate code; any event endpoint is `event_endpoint_not_allowed`.
- `retire_ambiguous` is gone (retirement is id-only).
- Captions are validated as words, not notation (`invalid_caption`): an edge caption must be only the relationship phrase, never the catalog line `from --caption--> to`.

## Resolved decisions (this session)

- **Retire is id-only.** `retire_edges` carries `id` (+ optional `reason`, `event_ids`). No `from`/`to`/`caption`/`bidirectional` matching, no ambiguity fallback: an unknown id is refused (`unknown_edge_id`).
- **`entity_unchanged` is a refusal, not an outcome.** Re-stating an existing entity with the same caption and no different description changes nothing; that is fishy, so it is refused with a hint (pass an `id` to rename, or change the description). Consequence: `edge_unchanged` likewise refuses a re-statement whose every event already touched that edge today.
- **One mutation per target per batch.** A second entity/edge mutation resolving to the same target is refused (`batch_conflict`), including the same caption created twice. This replaces the old "restate twice, count once" dedupe: duplicate assertions are refused, not folded.
- **Repair rounds may emit anything.** They are validated by the same rules; nothing is special-cased.
- **Revive + caption change is two changelog entries** (`edge.revive`, then `edge.update_caption`); one outcome is reported (`edge_revived`).
- Accepted outcomes: `entity_created`, `entity_updated`, `edge_created`, `edge_reinforced`, `edge_updated`, `edge_revived`, `edge_retired`. No `entity_unchanged`.
- Refusal codes: `unknown_entity_id`, `unknown_edge_id`, `unknown_entity_reference`, `event_endpoint_not_allowed`, `empty_caption`, `invalid_caption`, `empty_description`, `missing_event_ids`, `retire_assert_conflict`, `caption_conflict`, `identity_change`, `self_edge`, `edge_already_retired`, `compiler_owned_edge`, `batch_conflict`, `entity_unchanged`, `edge_unchanged`. (`event_event_edge` is covered by `event_endpoint_not_allowed`.)
- Validation is `classify → apply`: classify against a clone of the store (sequentially, so in-batch creates and earlier touches are visible), then replay only the accepted mutations on the real store. A refused mutation never applies partially; accepted mutations stay applied.

## Task 1 — edge identity, no merging

- **Lookup** identity = direction kind + normalized caption:
  - directional `(from, to, caption)`
  - bidirectional `(unordered pair, caption)`
  - The caption is part of the lookup key but **mutable via an explicit `id`** (the "same relationship, reworded" path). Direction and mutuality are not mutable at all.
- `A → B c`, `B → A c`, `A ↔ B c` are three edges with independent weights. Remove the earlier merge/`edge_merged_bidirectional` idea entirely.
- Direction and mutuality are immutable. A mutation that carries an `id` and a different `from`/`to`/`bidirectional` than the edge it names is refused (`identity_change`), not applied. To change them: retire the old edge, create the new one.
- Keep `findEdge(id?)` as the only lookup. Caption normalisation stays separator-folded (`normalizeCaption` in `ids.ts`).

## Task 2 — validation, refusals, no coercion

Turn the mutation batch into validate → apply. Replace every silent fallback:

| today | new |
| --- | --- |
| dangling `id` → create instead + warning | refuse `unknown_entity_id` / `unknown_edge_id` |
| unknown caption as endpoint → implicit entity with empty description | refuse `unknown_entity_reference` (with same-day candidates) |
| event endpoint in an agent edge → forced `builds` | refuse `event_endpoint_not_allowed` |
| empty caption/description | refuse `empty_caption` / `empty_description` (absent description = "no change") |
| caption with notation or punctuation (`Me --starts--> X`, `a - b`, `A (B) (C)`, commas, quotes, emoji) | refuse `invalid_caption`: Unicode letters/digits, spaces, apostrophes, single internal hyphens; entities may use one balanced `()` group |
| unchanged entity re-statement | refuse `entity_unchanged` |
| unchanged edge re-statement (all events already counted) | refuse `edge_unchanged` |
| two mutations for the same target in one batch | refuse `batch_conflict` on the second |
| retire + re-assert of the same edge in one batch | refuse `retire_assert_conflict` on both mutations |
| retiring an already retired edge | refuse `edge_already_retired` |
| retiring a `builds` edge | refuse `compiler_owned_edge` |
| entity rename onto an existing caption | refuse `caption_conflict` (list the colliding entity) |
| edge rename onto an existing caption between the same endpoints | refuse `caption_conflict` |
| missing/foreign `event_ids` | refuse `missing_event_ids` (must be this day's events) |
| self edge, event-event edge | refuse `self_edge` / `event_endpoint_not_allowed` |

Rules:

- Validation is pure: resolve refs and identities, collect `accepted` and `rejected` (code + message + offending mutation + hints such as candidate captions/ids). Apply accepted mutations only after the whole batch is classified.
- Rejections carry actionable text; include the current catalog excerpt needed to fix them.
- `apply.ts` loses `warnings`; `Warnings` becomes `Refusals` with codes. Anything unresolvable is a refusal, never a dropped mutation.
- Compiler-owned writes (author seed, derived `builds`) are not subject to agent validation.

Accepted outcomes (explicit response types, also used as changelog context):

`entity_created`, `entity_updated`, `edge_created`, `edge_reinforced` (weight only), `edge_updated` (caption changed via id), `edge_revived`, `edge_retired`.

## Task 2b — weight and recency (exact rules)

- create → `weight = 1`, `last_event_id` = the causing event
- re-statement (same edge, nothing else changes) → `+1` per distinct event, `last_event_id` updated, changelog `edge.reinforce`
- caption change via `id` → `+1`, `last_event_id` updated, changelog `edge.update_caption`
- retirement → `+1`, sets `retired_by` and `last_event_id`
- revival → `+1`, clears `retired_by`, changelog `edge.revive`
- counting is deduped per `(edge, event)` inside a day (a repeated event id inside one mutation counts once), and a mutation whose every event already touched the edge is refused as `edge_unchanged` rather than counted again
- `builds` edges: `weight` fixed at 1, never touched, never retired

## Task 3 — mechanical `builds` edges

- The agent may not author event edges at all (Task 2 refuses them). `builds` is reserved.
- After a day's batch is fully accepted, derive them from the day's changelog: every accepted mutation contributes `(event, entity)` pairs — entity mutations give one, relation mutations give both endpoints; dedupe; upsert `edg_<event>--<entity>` with caption `builds`, weight 1, `last_event_id` = that event.
- `builds` edges are excluded from the agent's catalog and from the stats "relations" counts. The UI keeps showing them under the existing event layer.
- Assert in tests: no agent edge leaves an event; every derived builds edge is justified by a changelog entry; no builds edge is retired or re-weighted.

## Task 4 — repair loop

Per day:

1. Turn 1: events (unchanged).
2. Round 0: model returns a mutation batch → validate → apply accepted → derive nothing yet.
3. If rejects exist, call the model again with: same day context, the accepted outcomes with their ids, the rejections, and the refreshed catalog (post-apply). It must return a **fix batch** using the same schema.
4. Repeat up to **3 repair rounds**. Each round's rejects replace the previous set; only open rejects matter.
5. Still not clean after round 3 → throw `AbortCompile` with the day, round count and remaining rejects. Compilation stops; finished days stay on disk.
6. Day is clean → derive `builds` → checkpoint.

Repair rounds are **not** retries: they do not count toward the global retry budget of 10 (25 days × 3 rounds would exhaust it immediately). They do cost tokens; log rounds used per day in the report.

Prompt: a dedicated repair call, same system prompt, explicit "fix only these, do not restate accepted mutations". Reuse the exact mutation schema.

## Task 5 — catalog, prompt, report

- Catalog for the agent: entities (id | caption | description) and **active entity↔entity relations only** (id | from --caption--> to | bidirectional | w | last). No `builds`.
- Prompt: identity rules (direction/mutuality are part of the relationship and cannot be changed in place), several-relations rule, weight/recency usage, refusal-oriented instructions ("only reference ids that appear in the catalog; every mutation must carry this day's event ids"), and that event edges are compiler-owned.
- Report: replace `warnings` with `refusals` (code counts), per-day `repair_rounds`, and the final refusal list when aborting. Keep token/retry accounting.
- Changelog: add `round` to each entry so repairs are auditable, and keep `edge.reinforce` / `edge.revive`.

## Task 6 — eval and stats

- Eval metrics: refusal counts by code, revived edges, weight distribution (mean/max/share of w1), rounds used, plus the existing duplicate/split/resurrection/builds-coverage set.
- Stats page: add "revived relationships" (edge, pair, caption, revived by event/date, previous retire event/date, weight) and a refusal summary per compile. Exclude `builds` from multi-edge pair counting; keep them in "most mentioned".
- Details panel: show `w` and last-touched date on relation rows.

## Task 7 — UI recency sort

Neighbours are currently sorted by the node's own last event. Sort by the incident **relation's** recency (max over the edges connecting it to the selected node), so a stale node with a freshly touched relation ranks accordingly. Keep pagination at 15.

## Task 8 — verify

1. `node --test`, `npx tsc --noEmit`, `npx vite build`.
2. Compile `sample-journal-25` (`npm run compile -- ./sample-journal-25 --out ./out-25`, ~4 min, no consent needed) and run `npm run eval -- ./out-25`.
3. Check in the report: repair rounds per day, refusals (should be few; inspect each code), zero agent-authored event edges, weight spread, revived edges.
4. Browse: sort order, relation weight/last in details, stats revival table, pagination.
5. Update `README.md` (commands, semantics, current numbers) and `PLAN.md` results. Not `SPEC.md`.

## Files expected to change

```
src/compile/apply.ts      validate → apply, refusals, identity, weight; drop warnings/implicit creation
src/compile/graph.ts      EdgeNode weight/last_event_id (already in place)
src/compile/model.ts      schema: `id`, retire `id`-only, description optional vs empty
src/compile/prompts.ts    catalog without builds, identity/weight rules, refusal-oriented instructions, repair prompt
src/compile/index.ts      repair loop, builds derivation timing, report fields, catalog filtering
src/compile/report.ts     refusals instead of warnings, repair rounds
src/compile/llm.ts        (unchanged; repair rounds bypass the retry budget on purpose)
src/cli.ts                summary line (refusals/rounds instead of warnings)
src/eval/metrics.ts       refusal/weight/revival metrics
ui/types.ts, ui/Stats.tsx, ui/Details.tsx, ui/Graph.tsx, ui/App.tsx   weight, revival table, relation recency sort
test/apply.test.ts        fix the 3 known failures, add refusal/identity/weight/repair tests
```

## Notes and constraints

- Global retry budget stays 10 (malformed/schema/transport). Repair rounds are separate, capped at 3 per day, and must not consume that budget.
- Two zod schemas are needed for entity descriptions: `description` absent = no change, `description: ""` = refusal. Do not default it to `''`.
- No merging of directional edges, ever; if the model wants mutuality it must retire and create.
- Author entity `ent_me` is compiler-seeded before the first day; agent mutations on it follow the same event-id rule.
- Defer: entity merging, catalog slimming for prompt size, parallel/batched event extraction. They stay in the backlog until measured on `sample-journal-25`.

## Results — Task 8 (verified)

Commands run:

- `npm test` → 26/26 pass.
- `npx tsc --noEmit` → clean.
- `npx vite build` → clean (`ui/dist` rebuilt).
- `npm run compile -- ./sample-journal-25 --out ./out-25` → final cold run 162.2 s, 43 LLM calls, 0 retries, 510 252 prompt / 38 521 completion tokens; survey reused (`strategy.json` / `dates.json`). Earlier cold runs of the same corpus: 166.6 s (566 edges, before caption validation) and 204.3 s (615 edges, with caption validation).
- `npm run eval -- ./out-25` → see below.
- `npm run serve -- --data ./out-25 --port 4399` + `GET /api/data` → payload contains `weight`/`last_event_id`, `report.days`, `report.refusals`, changelog `round`.

Snapshot of `out-25` (25 entries):

| metric | value |
| --- | --- |
| events / entities / edges | 80 / 130 / 634 |
| entity relations / builds | 219 / 415 |
| retired | 0 |
| builds coverage | 78/80 = 0.975 |
| duplicates / split candidates / resurrections | 0 / 0 / 0 |
| captions violating the caption rule | 0 |
| weight mean / max / share w1 | 1.53 / 13 / 0.813 |
| repair rounds | 18 total, max 2/day, 16 days repaired |
| refusals | 160: `entity_unchanged` 87, `unknown_entity_reference` 44, `unknown_entity_id` 27, `invalid_caption` 1, `unknown_edge_id` 1 |

Structural checks on the produced graph (scripted):

- 0 agent-authored edges with an event endpoint.
- 0 `builds` edges with `weight != 1`, retired, or without a justifying accepted mutation in the changelog.
- 0 duplicate active relation keys `(direction kind, endpoints, normalized caption)`.
- 0 entities with an empty description.
- 0 captions violating the caption rule on entities or relations (no `-->`, `--`, `|`, comma, quote, emoji; entity parentheses balanced).
- 3 changelog rounds present (0, 1, 2).

What this shows about the API: the model reliably tries to (a) invent ids for new entities and (b) restate unchanged entities to "mark" them; both are refused with actionable text and fixed in the next round. No compilation aborted, no unresolved refusal.

### Caption validation and prompt fix

`invalid_caption` refuses any caption that is not words: Unicode letters/digits, spaces, apostrophes, single internal hyphens; entity captions may additionally carry one balanced `(...)` group. Edge captions may not contain parentheses at all. The prompt now states that `from --caption--> to` in the catalog is a rendering, that the caption is only the phrase between the dashes, and that a new entity must omit `id` (the compiler assigns it); repair rounds also get a per-code "how to fix" list.

Two cold samples were taken. The first aborted at day 6 (12 open refusals after 3 rounds) because the model kept re-inventing ids; after strengthening the creation/repair instructions the next run completed with `unknown_entity_id` down from 90 to 27. This is one sample each way — not a measured improvement.

### Not verified

- **Human browsing.** Sorting, details weight/last, revived table and refusal summary were only checked by type-check + build + the `/api/data` payload, not visually in a browser.
- **Retire/revive in a real compile.** This run produced 0 retired relations, so the revival path is covered only by unit tests.
- **A/B against the previous 25-entry graph.** `out-25/` was overwritten by this compile and no copy of the pre-iteration 25-entry run exists (`out/` and `out-v1/` are full-journal runs). No like-for-like baseline was measured.

### Assumptions taken

- `retire_edges` is id-only, so retirement requires reading the catalog id (the prompt and refusal messages say so).
- `weight` counts distinct `(edge, event)` pairs per day; a single mutation listing the same event twice counts once, and retire/revive with an event that already touched the edge does not add weight.
- `entity_unchanged` / `edge_unchanged` / `batch_conflict` are refusals rather than accepted no-ops, per the strict-API rule.
- Duplicate entity/edge targets inside one batch are refused; the batch is not partially "merged".

## UI spike → decision (graph view)

Two requests drove a UI-only iteration; no compile or mutation-API change.

**Bundles — B4 (chosen after the B2 spike failed visually).** Several relations between the selected node and one neighbour collapse to one connector with a `×N` badge at the midpoint. The badge is clickable: it opens a focused pair view (only those two nodes, the full relation card on the edge between them: caption, `w`, last date, `retired`). `Esc` or "← all relations" returns. B2 (relation card under every neighbour box) was rejected: cards inflated column heights until the graph overflowed the panel and neighbours overlapped/hid each other. Cards are now used only in the focused pair view, where there is room.

**Both sides.** Incidents are grouped per `(side, neighbour)`; a neighbour with a directional edge in each direction gets a box on both sides with its edges on the matching side. Bidirectional edges count as outgoing (right). Side membership is computed from the visible edges, so hiding retired edges/events updates it. Dual instances are placed independently and paginated per side (a dual neighbour counts once per side); that interaction is known and untested with large fan-outs (`Me` has 101 right-side neighbours, `out-25` has exactly one dual pair: `Me`/`Diet`).

SPEC updated for both rules, including the explicit abbreviation exception for `×N`.

Verification: `tsc --noEmit`, `vite build`, served `out-25`; visual confirmation by the human. Browser back/breadcrumbs do not include the focused pair view (it is a view state, not node navigation); only `Esc` / the in-view button leave it.
