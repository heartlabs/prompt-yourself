# journal-graph

Compiles a markdown journal into a browsable graph of **events**, **entities** and **captioned edges**, then serves a three-pane explorer.

Requirements: [`specs/`](./specs/README.md). Technical plan: `PLAN.md`. Working rules and workflow: `AGENTS.md`.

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
3. **Per entry, chronologically:** extract events → ask for changes to the read model → check and apply → up to 3 further rounds for refused changes → checkpoint. The edges from events follow from the accepted changes.
4. **Consistency check:** rebuild the graph from the change log and fail on any difference.

Retries of malformed output and of failed requests are capped for the whole compilation (10). Further rounds do not consume them, but do cost tokens. LLM responses are cached; reruns and prompt iterations are cheap.

## Artifacts (`--out`, default `./out`)

| file | content |
| --- | --- |
| `graph.jsonl` | events, entities, edges (one JSON object per line); the first line holds the format version |
| `changelog.jsonl` | every change, with the date of its entry and the event ids that caused it |
| `entries.json` | `date → path + full markdown` for the UI |
| `strategy.json` | the survey's extraction strategy (editable, reused) |
| `dates.json` | per-file date decisions with confidence + reason |
| `compile-report.json` | counts, skips, refusals, outcomes, further rounds per entry, tokens, retries |
| `malformed/<n>.json` | answers that were malformed, each with the label of its call and the reason; absent when there was none |
| `.cache/llm/` | raw validated LLM responses |

## Flags

```
compile <dir> [--out ./out] [--model deepseek-flash] [--limit N] [--no-cache] [--refresh-survey]
serve [--data ./out] [--port 4321] [--open]
eval <out> [--baseline <out>]
check <out>
```

A graph that an older version compiled is not read any more: compile the journal again. `check` compares a graph with its change log.

`--limit N` compiles only the first N dated entries (smoke tests). Delete `out/` (or `out/strategy.json` and `out/dates.json`) for a fresh survey; keep `out/.cache` to reuse LLM calls.

## Tests

```bash
npm test
npm run typecheck
npm run spec-coverage              # binding sentences of specs/ that nothing covers
npm run spec-coverage -- <words>   # what covers the sentences with these words
```

A test names the requirements it covers by file and quoted words (`covers`), or by what the compile agent reads (`prompts`, never enough for a `MUST`). A code construct whose design rules out every violation names them in a `COVERS:` comment.

## Iteration loop

- `sample-journal-25/` = the **first 25 chronological entries** (2026-05-04 → 2026-07-29) of the full journal. Later entries reference earlier ones, so a time-contiguous prefix is the only honest small corpus. **~4.5 min** cold, seconds warm. This is the only corpus we work on until further notice.
- `npm run eval -- ./out-25` prints graph-quality metrics (duplicates, split candidates, resurrections, update:create ratio, weight spread, display states, expectations at creation, revivals, further rounds, refusals, events with an edge, tokens).
- UI-only changes need no recompile: `npm run dev` against an existing `out/`.
- **Never recompile the full journal without explicit consent** (`AGENTS.md`). Iterate on `sample-journal-25/` only.
- Editing a prompt invalidates the cache for the affected calls only (cache is keyed by the exact prompt).
- Speed-ups are not implemented yet. The one under consideration is a slimmer read model in the update call (captions for everything, descriptions only for candidates); it needs the A/B evaluation below before it can be trusted.

## Evaluating a change of the read model input (A/B, no vibes)

Run both variants over `sample-journal-25/` with the same survey/strategy, separate `--out` dirs, then compare:

1. `entities created per entry` and duplicate-caption rate (normalized captions).
2. Split-entity heuristic: entities sharing the same event neighbors with high caption similarity.
3. "Resurrection": a caption created again after having been used.
4. Changelog shape: `entity.update` vs `entity.create` (a healthy read model updates more than it creates).
5. Refusals: counts by code (a rising count means the prompt is losing clarity).
6. Prompt tokens and wall time.
7. Hand-check ~20 known-persistent entities (close people, long projects, …) — their event lists must be continuous, with no twins.

## Where the code is

| folder | content |
| --- | --- |
| `src/graph/` | the graph, its changes, the one writer `apply`, the check of proposed changes, replay, derived values; no files, no network |
| `src/compile/` | scan, survey, LLM client, prompts, rounds per entry, output files, consistency check |
| `src/view/` | what the UI shows, without React: neighbours, search, navigation, history, statistics |
| `src/serve/`, `src/eval/`, `src/cli.ts` | local server, measures, commands |
| `ui/` | React components on top of `src/view/` |
| `tools/` | spec coverage |

What the graph means, what the compiler refuses and what the UI shows is in [`specs/`](./specs/README.md). Left open there, and decided in the code:

- **Captions are words, not notation.** Allowed: Unicode letters/digits, spaces, apostrophes and single internal hyphens; entity captions may use one balanced `()` group (`Birds (Movie)`).
- Also refused: an edge from an entity to itself, an entity listed without a change, and an edge asserted again by an event that already asserted it.
- A neighbour with several edges counts by its best display state, highest weight and newest recency. Edges from events have none of these and come last.
- The topbar toggle `show ended` hides ended edges; it is on when the UI opens.

## Known rough edges (`out-25-v5b`, 25 entries)

- 109 events / 131 entities / 235 edges between entities / 470 edges from events; 0 duplicate groups, 0 resurrections, 1 split candidate (a topic and its workflow).
- **`eval` does not see every twin.** In `out-25-v4d` one person was two entities, once by name and once by relation, and `eval` still reported 0. Look at the list of entities as well.
- Edge weights: mean 1.9, max 21, 63 % are w1. In a sample of 20 asserted edges, the events of about 5 did not really show the edge. Broad edges collect the most weight.
- **Two runs differ a lot.** Under one earlier prompt, two runs gave 226 and 286 edges. A single run proves little.
- Expectations at creation: 11 durable, 19 temporary, 205 none. No durable edge is about a building project. A few lasting facts are still unmarked.
- 17 of the 19 temporary edges are expired at the end of the run, because their dates lie before the newest entry.
- 2 refusals (`entity_unchanged`), both fixed in one further round.
- Entity descriptions stay short (longest 290 characters, median 126), because the prompt asks for at most 300. The price: an update can drop a lasting fact to make room. About 5 of the 33 updates still carry news.
- No edge was ended or revived in any run, so both are covered by tests only.
- 4 events caused no accepted change and have no edge.
- **A run can be cancelled by an answer that repeats itself** until the token limit (`out-25-v5a`, entry 24 of 25). It is rare, and the earlier prompt did it as well. The compiler does not retry a truncated answer.
- DeepSeek sometimes does not answer until the timeout of 5 minutes. The request is then retried, so a run can take 17 minutes instead of 3.
