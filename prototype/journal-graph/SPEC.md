# Journal → Graph

## Context

A journal is a recursive folder tree of markdown files. Together they form one chronological journal.

Two long-term goals:

1. An agent can reason about a very large journal without loading it into context.
2. A human can browse the journal as a graph, node by node, to get new insights or to see how an agent would understand it.

This prototype targets **goal 2 only**, and doubles as a devtool for inspecting the graphs we produce.

## Compilation

`compile <folder>` — recursive scan of `**/*.md`.

- One file = one day's entry. An LLM assigns each file a date from its content and/or path — never filesystem timestamps.
- **No date rule is hardcoded.** The LLM first surveys the whole journal and derives an extraction strategy (how dates are encoded, what counts as one event, what is boilerplate, how entities are named). That strategy drives the run and is stored for inspection.
- Files without a determinable date, and duplicate dates, are skipped and reported.
- Entries are compiled chronologically. Per entry the agent first extracts **events**, then updates the **read model** (entities and relations).
- The agent sees the entry, that day's events, and the catalog of **active** entities and entity↔entity relations, including each relation's weight and recency. It does not see compiler-owned event edges or retired relations — which is why re-stating a retired relationship is treated as a revival rather than a mistake.
- Every mutation names the event(s) that caused it.
- **Nothing fishy is accepted.** Inconsistent mutations are refused with a specific reason and a clear explanation in the response; nothing is coerced, guessed, or silently dropped. Accepted mutations stay applied. The agent gets the refusals back: after its first attempt it has up to three further rounds to clean up the day; if the day is still not clean, the compilation is cancelled with an error.
- Malformed model output is retried within a global budget; exceeding it cancels the compilation (token guard).
- The LLM is hosted DeepSeek.

## Graph model

**Event** — immutable, created once.

- `id`, `datestamp`, short description of what happened
- outgoing edges to entities

**Entity** — a person, mood, object, place, concept, fantasy, anything.

- `id`, `caption` (parentheses for disambiguation, e.g. `Birds (Movie)` vs `Birds (Animal)`), short description
- at least one incoming edge from an event
- edges to/from other entities

**Edge**

- `id`, `from`, `to`, `bidirectional`, `caption`
- `weight`: how many events have asserted or touched this relationship
- recency: when it was last touched — the date of the most recent event that asserted or changed it

There is always exactly one entity for the journal's author, the first-person "I".

### What the compiler owns

- **Event → entity edges are mechanical.** An event gets one edge to every entity it created or updated, and to both endpoints of every relation it created or changed. The agent never authors these; it only declares which events caused which mutation.
- **All other edges are entity ↔ entity** and authored by the agent.

## Semantics

- Entities and edges are a **read model of a point in time, not universal truth**. Captions, descriptions, and relations change as the journal progresses.
- **Events are English and first person**, regardless of the journal's language.
- **Entity descriptions** are compact, first person definitions of what the thing is and why it matters to me.
  - Never a restatement of the latest event, never a history of what happened, no recency bias.
  - No dates or one-off details, except when the entity *is* a dated occasion ("Tom's birthday", "graduation day").
  - Update only when the entry changes what the thing means; correct staleness, but do not overwrite enduring meaning with momentary state.
- **Several relationships between the same two entities are normal.** One edge per distinct relationship. Direction and mutuality are part of what a relationship is: `A → B`, `B → A`, and `A ↔ B` are three different edges, even with the same caption, each with its own weight. They are never merged automatically.
- Ending a relationship is legitimate, with or without a replacement.
- Re-stating a relationship raises its weight instead of duplicating it. Re-stating a retired relationship revives it and raises its weight; both outcomes are explicit and observable.

## Refusals and outcomes

- Refused: unknown ids, unknown entity references, empty captions or descriptions, a batch that contradicts itself, renaming an entity or relation onto an existing caption, changing the direction or mutuality of an existing relationship in place, and any other inconsistency.
- Accepted with an explicit outcome: a re-statement of an existing relationship (weight increase) and the revival of a retired one.
- A refused mutation is never partially applied. Outcomes and refusals are visible to the agent and in the compile report.

## Change log

Every mutation is recorded outside the graph, with the event(s) that caused it: creation, caption and description changes, weight increases, retirement, revival. It is the troubleshooting record and the basis for the history shown in the UI.

## UI

`serve` — local server over a compiled graph. Three sections:

- **Left**: fulltext search; clicking a node centers it.
- **Center**: the selected node with its incoming/outgoing edges only. Neighbours are ordered by recency and paginated. A neighbour connected in both directions is shown on both sides. A toggle hides events so only the entity layer is shown.
- **Several relations between the selected node and one neighbour** are collapsed into a single connector with a count badge (`×8`). Clicking the badge opens a focused view of just those two nodes with every relation shown in full on the edge.
- **Right**: details. For an entity, its relations come before its events; event rows in that list are clamped, the full text is one click away.

Rules:

- Starts with no selection.
- Browser back and the in-app back button walk the navigation history.
- Breadcrumbs show the path taken: extended by graph navigation, reset by a pick in the left navigation; an event is shown as "Event" plus its id.
- Never abbreviate anything else. Summaries, captions and descriptions are always readable in full; the only exceptions are the clamped event rows in details, the `Event + id` breadcrumb and the `×N` relation-count badge in the graph, each one click from the full text.
- The history of a node includes the life cycle of its relations — created, changed, retired — on both endpoints.
- A **statistics page** aggregates the graph to find patterns: nodes connected by several edges, entities that co-occur without being connected, most mentioned vs most connected, retired and revived relationships.

## Out of scope (v1)

- Agent reasoning over the graph.
- Time travel / "as of date" views, timelines, snapshots.
- Entity kinds/types.
- Embedding- or fuzzy-based deduplication.
- Merging entities or relationships.
- Any UX beyond the bare browsing loop.
