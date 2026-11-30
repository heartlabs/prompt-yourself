# Plan — iteration 6

Technical plan for the work of this iteration. The spec is in `specs/`; where this
plan and a spec disagree, the spec wins and we stop.

- One iteration only. Every step concrete and verifiable.
- Do not plan past the spec. A gap is a spec problem: take the work back with
  `workflow_advance({ state: "S1" })`.
- This file is replaced when the next iteration starts. The finished plan is moved
  to `archive/PLAN-<id>.md`.

## Scope of this iteration

Two UI-only changes, both already in `specs/journal-graph.md` § UI:

1. `hide events` — toggle renamed, on by default, and it hides events in the left pane
   as well as in the centre graph. Right pane, breadcrumbs, statistics: unchanged.
2. Fulltext search also matches relation captions; a node reached only that way lists
   after nodes matched by their own text.

No compiler, changelog, graph-data or spec change. Files touched: `ui/App.tsx`,
`ui/Search.tsx`, and the rebuilt `ui/dist/*`.

## Steps

### 1. `ui/App.tsx` — toggle default, label, copy, wiring

- `const [hideEvents, setHideEvents] = useState(false)` → `useState(true)`.
- Toggle label `hide events in graph` → `hide events`.
- Centre empty prompt, second line `Search on the left, or start with the newest events.`
  → `Search on the left.` (first line stays `Pick a node to start browsing.`).
- Pass `hideEvents={hideEvents}` to `<Search …>`.
- Nothing else in this file changes; `Graph` already receives `hideEvents`.

### 2. `ui/Search.tsx` — carry the flag, filter events, match relation captions

- `Props` gains `hideEvents: boolean`; destructure it; add it to the `rows` memo deps.
- Direct matching (existing loop): when `hideEvents` is on, skip every event node as a
  candidate, so events neither list nor match. When off, behaviour is exactly today's.
- Edge-caption matching, in the same memo after the direct loop, one pass over
  `index.edges` (no per-node scans, no new index field):
  - if `edge.caption.toLowerCase().includes(trimmed)`, both endpoints are candidates at
    a score worse than every direct match;
  - endpoint candidates are entities only (an event never surfaces this way — the spec
    says events surface on their own text only);
  - a node already matched directly keeps its better score; a node reached by several
    edges counts once. Implement with a `Map<nodeId, score>` over the whole memo so a
    node yields exactly one row.
- Score order stays `0` caption prefix, `1` caption includes / event datestamp, `2`
  description includes, `3` relation caption only. Existing comparator
  (score, then `nodeLabel`) is unchanged, so relation-caption rows land at the end and
  the `.slice(0, 60)` cap still applies to the merged list.
- Empty query with `hideEvents` on: rows are `[]` and the results area shows the single
  muted line `events are hidden` instead of a list; the `newest events` head is not
  rendered in that state. Empty query with `hideEvents` off: unchanged (`newest events`,
  25 newest events).
- `nothing found` stays what it is today: a non-empty query with no rows.
- Row markup, keyboard handling (`↑`/`↓`/Enter) and the sub-line text are unchanged for
  all rows; a relation-caption row shows the node's description like any other row.
  No match explanation is added — that was ruled out of scope in S1.

### 3. Rebuild the served UI

- `npm run build:ui` (the server serves `ui/dist`, `vite.config.ts` `outDir: 'dist'`
  with `emptyOutDir`).

## Verification

Agent-run, after the steps:

1. `npx tsc --noEmit` — typecheck of `src`, `ui`, `test` (no typecheck is part of
   `build:ui`, so this is a separate gate).
2. `npm test` — existing suite; nothing in it covers the UI, so this only proves nothing
   else broke.
3. `npm run build:ui` — build succeeds and `ui/dist` is rewritten.
4. `git status --porcelain` — the diff is limited to `ui/App.tsx`, `ui/Search.tsx`,
   `ui/dist/*`, `PLAN.md` and `specs/journal-graph.md`.
5. Code read-back against the spec, three claims only: (a) the default is hidden and the
   label is `hide events`; (b) with the flag on, no event row can be produced by search;
   (c) a node whose only match is an edge caption scores worse than every direct match.

Not verified by the agent (needs a browser — S6 manual test): rendered behaviour.

S6 checklist, with `npm run serve -- --data ./out-25`:

- Load: `hide events` is checked; left pane shows only the muted `events are hidden`
  line; centre shows `Pick a node to start browsing.` / `Search on the left.`.
- Untick `hide events`: the 25 newest events list under `newest events`, as before.
- With events hidden, type a word that only exists in event text → `nothing found`.
- Type an entity caption word → that entity lists first.
- Type a word that comes from a relation caption and is unlikely to be in node text
  (e.g. `father`, from `is father of`) → both endpoints appear, below any entity whose
  own text matches the same word.
- Select an entity with events: the centre graph is entities-only while hidden, the
  right pane still lists its events, and a details row still opens the event.
- Statistics page: unchanged.
