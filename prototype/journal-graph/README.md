# journal-graph

Compiles a markdown journal into a browsable graph of **events**, **entities** and **captioned edges**, then serves a three-pane explorer.

Requirements: `SPEC.md`. Technical plan: `PLAN.md`. Working rules and workflow: `AGENTS.md`.

## Quick start

```bash
npm install

# 1. compile (needs DEEPSEEK_API_KEY in env or .env.local)
npm run compile -- ./sample-journal --out ./out          # full: ~19 min
npm run compile -- ./sample-journal-25 --out ./out-25          # first 25 entries: ~5 min

# 2. build the UI once
npm run build:ui

# 3. browse
npm run serve -- --data ./out --open
```

Then open http://127.0.0.1:4321 (or `--port`). Three panes: search / 1-hop graph / details.

For UI iteration: `npm run dev` (vite on :5173, proxies `/api` to :4321).

## Compile pipeline

1. **Scan** `**/*.md` recursively.
2. **Survey** (one LLM pass, chunked if huge): the model reads the whole journal, writes an extraction *strategy* (how dates are encoded here, what counts as one event, what is boilerplate, how entities are named) and assigns a date to every file. No date rule is hardcoded.
3. **Per day, chronologically:** extract events → ask for a mutation batch → validate and apply → repair refused mutations (up to 3 rounds) → derive the compiler-owned `builds` edges → checkpoint.
4. Retries are capped globally (10) to protect the token budget. Repair rounds are separate (they do not consume the retry budget) but do cost tokens. LLM responses are cached; reruns and prompt iterations are cheap.

## Artifacts (`--out`, default `./out`)

| file | content |
| --- | --- |
| `graph.jsonl` | events, entities, edges (one JSON object per line) |
| `changelog.jsonl` | every mutation, with the event ids that caused it |
| `entries.json` | `date → path + full markdown` for the UI |
| `strategy.json` | the survey's extraction strategy (editable, reused) |
| `dates.json` | per-file date decisions with confidence + reason |
| `compile-report.json` | counts, skips, refusals, per-day repair rounds, tokens, retries |
| `.cache/llm/` | raw validated LLM responses |

## Flags

```
compile <dir> [--out ./out] [--model deepseek-flash] [--limit N] [--no-cache] [--refresh-survey]
serve [--data ./out] [--port 4321] [--open]
```

`--limit N` compiles only the first N dated entries (smoke tests). Delete `out/` (or `out/strategy.json` and `out/dates.json`) for a fresh survey; keep `out/.cache` to reuse LLM calls.

## Tests

```bash
npm test
```

## Iteration loop

- `sample-journal-25/` = the **first 25 chronological entries** (2026-05-04 → 2026-07-29) of the real journal. Later entries reference earlier ones, so a time-contiguous prefix is the only honest small corpus. **~4.5 min** cold, seconds warm. This is the only corpus we work on until further notice.
- `npm run eval -- ./out-25` prints graph-quality metrics (duplicates, split candidates, resurrections, update:create ratio, weight spread, revived edges, repair rounds, refusals, builds coverage, tokens).
- UI-only changes need no recompile: `npm run dev` against an existing `out/`.
- **Never recompile the full journal without explicit consent** (`AGENTS.md`). Iterate on `sample-journal-25/` only.
- Editing a prompt invalidates the cache for the affected calls only (cache is keyed by the exact prompt).
- Speed-ups are not implemented yet. The one under consideration is a slimmer turn-2 catalog (captions for everything, descriptions only for candidates); it needs the A/B evaluation below before it can be trusted.

## Evaluating a catalog change (A/B, no vibes)

Run both variants over `sample-journal-25/` with the same survey/strategy, separate `--out` dirs, then compare:

1. `entities created per entry` and duplicate-caption rate (normalized captions).
2. Split-entity heuristic: entities sharing the same event neighbors with high caption similarity.
3. "Resurrection": a caption created again after having been used.
4. Changelog shape: `entity.update_*` vs `entity.create` (a healthy read model updates more than it creates).
5. Refusals: counts by code (they are the API telling the model it was unclear; a rising count means the prompt is losing clarity).
6. Prompt tokens and wall time.
7. Hand-check ~20 known-persistent entities (Marina, Carmen, Verena, AMS, business plan, …) — their event lists must be continuous, with no twins.

## Current semantics

- Events and entity descriptions are English, first person, regardless of the journal's language.
- The author is always an entity (`ent_me`) and anchors what I feel/want/do.
- **The mutation API refuses instead of coercing.** Unknown ids, unknown endpoints (no implicit entities), events as endpoints, empty captions/descriptions, captions containing notation or punctuation (`Me --starts--> X`, `a - b`), missing/foreign `event_ids`, direction or mutuality changes in place, renames onto an existing caption, self edges, duplicate targets in one batch, retire+restate of the same edge, already-retired edges, and mutations that change nothing are all refused with a code and an actionable message. A refused mutation is never partially applied; accepted ones stay applied. The model gets up to three repair rounds per day.
- **Graph view:** neighbours are placed by edge direction; a neighbour connected in both directions is drawn on both sides. Two or more relations between the selected node and one neighbour become a single connector with a `×N` badge; clicking it opens a focused pair view listing every relation in full (caption, weight, recency).
- **Captions are words, not notation.** Allowed: Unicode letters/digits, spaces, apostrophes and single internal hyphens; entity captions may use one balanced `()` group (`Birds (Movie)`). An edge caption is only the relationship phrase — never the catalog rendering `from --caption--> to`.
- **Edges are identified by direction kind + normalized caption.** `A → B "x"`, `B → A "x"` and `A ↔ B "x"` are three relationships with independent weights. Direction and mutuality are immutable; retirement is by edge `id` only.
- **Weight/recency:** `weight` = number of distinct events that asserted or touched the edge (one per `(edge, event)` per day), `last_event_id` = the last one. Create = 1; restatement, caption change, retirement, revival count the day's events that had not touched the edge yet.
- Every event→entity edge is compiler-owned `builds` (weight 1, never retired, never edited, derived from the accepted mutations of the day). The agent never authors event edges; the catalog never shows them.

## Known rough edges (`out-25`, 25 entries)

- 80 events / 130 entities / 634 edges (219 entity relations + 415 builds), 0 retired; builds coverage 97.5 %; 0 duplicate groups, 0 resurrections, 0 split candidates; 0 captions violating the caption rule.
- Relation weights: mean 1.53, max 13, 81 % are w1 — most relationships are still mentioned once.
- 160 refusals, all repaired inside the day: `entity_unchanged` 87, `unknown_entity_reference` 44, `unknown_entity_id` 27, `invalid_caption` 1, `unknown_edge_id` 1. The model still restates unchanged entities and occasionally invents ids; both are refused and fixed in the next round (18 repair rounds total, max 2 per day).
- 2 events caused no accepted mutation and therefore have no `builds` edges.
- No relationship was retired or revived in this run, so the real-world revival path is only covered by unit tests.
- Entity descriptions are still revised rarely (`update:create` 0.1).
- Robustness is not guaranteed: one of three cold runs of this corpus aborted at day 6 with 12 refusals open after 3 repair rounds (model kept re-inventing entity ids). The repair prompt was strengthened afterwards and the next run completed, but a single sample proves nothing.
