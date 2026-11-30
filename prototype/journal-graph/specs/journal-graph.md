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
- The agent sees the entry, that day's events, and the whole catalogue: entities and every relation, **ended ones included**, each with its status, expectation, expiry, weight and recency. Only the compiler-owned event edges are withheld. Ended relations are shown because they are how the agent knows a claim already stopped.
- **Reviving is explicit and names the relation by id.** A restated caption does not bring a claim back.
- Every mutation names the event(s) that caused it.
- **Nothing fishy is accepted.** Inconsistent mutations are refused with a specific reason and a clear explanation in the response; nothing is coerced, guessed, or silently dropped. Accepted mutations stay applied. The agent gets the refusals back: after its first attempt it has up to three further rounds to clean up the day; if the day is still not clean, the compilation is cancelled with an error.
- Malformed model output is retried within a global budget; exceeding it cancels the compilation (token guard).
- The LLM is hosted DeepSeek.

## Graph model

**Event** — immutable, created once.

- `id`, `datestamp`, short description of what happened
- outgoing edges to entities
- Episodes live here: a day with no standing-claim change is a normal day.

**Entity** — a person, mood, object, place, concept, fantasy, anything.

- `id`, `caption` (parentheses for disambiguation, e.g. `Birds (Movie)` vs `Birds (Animal)`), short description
- at least one incoming edge from an event
- edges to/from other entities

**Edge** — one relationship, one claim.

- `id`, `from`, `to`, `bidirectional`, `caption`
- `expectation`: `durable` | `temporary` | absent.
- `expiry`: a date, present exactly when `expectation` is `temporary`.

**Derived at load, never stored:**

- **status** — current, or ended together with the event that ended it.
- **weight** — the size of the set of events that have asserted the claim. A creation asserts it too: one justified by several events contributes all of them, not one per mutation.
- **recency** — the date of the most recent event in that set.
- **display state** — see below.

All four are folds over the change log.

There is always exactly one entity for the journal's author, the first-person "I".

### What the compiler owns

- **Event → entity edges are mechanical.** An event gets one edge to every entity it created or updated, and to both endpoints of every relation it created or changed. The agent never authors these; it only declares which events caused which mutation.
- **All other edges are entity ↔ entity** and authored by the agent.

## Semantics

- Entities and edges are a **read model of a point in time, not universal truth**. An entity's caption and description are refined as the journal deepens what the thing means. An edge's wording never changes; what changes is whether its claim is current.
- **Events are English and first person**, regardless of the journal's language.
- **Entity descriptions** are compact, first person definitions of what the thing is and why it matters to me.
  - Never a restatement of the latest event, never a history of what happened, no recency bias.
  - No dates or one-off details, except when the entity *is* a dated occasion ("Tom's birthday", "graduation day").
  - Update only when the entry changes what the thing means; correct staleness, but do not overwrite enduring meaning with momentary state.
- **Several relationships between the same two entities are normal.** One edge per distinct relationship. Direction and mutuality are part of what a relationship is: `A → B`, `B → A`, and `A ↔ B` are three different edges, even with the same caption, each with its own weight. They are never merged automatically.

### Relations

- An edge holds from the event that makes it true until an event makes it false.
- **Ending is a confident claim, and it is content.** An ended edge says the claim is not true now, so doubt never ends one: if the journal hints that a claim stopped but does not say so, the claim stays current and the doubt stays in the entry. The ending event's description carries what happened.
- **An edge's caption is the claim, not a label on it.** Editing it in place would reattribute past events to words the journal never used, so changed meaning is a new edge with its own evidence. Typos are no exception.
- **Asserting a current edge** adds its events to the evidence set. **Asserting an ended edge** revives it — the same edge, current again, evidence intact.
- **An edge never negates another edge.** After "she moved out", `lives with` is ended and reads as "used to live with"; there is no `lives no longer with`. A new state is a new claim (`lives on her own`). The occasion itself may be an entity.

### Captions

- A caption is a **present-tense predicate phrase**: `builds`, read with the ended marker as "used to build".
- **The endpoints supply subject and object.** `Me --invests in--> Pottery`. A caption never repeats the caption of either of its endpoints.
- The `to` endpoint may be the object of the verb (`walks to`) or the topic of a clause (`thinks the plan is worth keeping`).
- **Other entities may be named as prose**: `Me --drives Ana to--> School`. Such a mention is text, not a link; the event carries the link.
- **No expectation in the caption.** No dates, no "for now", no "temporarily", no "expected to" — the marker and the expiry carry that.
- **No future tense.** A future fact is written as a present expectation, `is expected to move to`, with the date in the expiry field. The expectation is always the diarist's; anyone else's is a fact about them.

### Expectation and expiry

`expectation` (how long the claim is expected to hold) and status (whether it holds) are separate: one enum would make "durable but ended" unrepresentable.

- **durable** — a change would have been mentioned in the journal. Silence proves nothing, ever.
- **temporary** — expected to resolve, so it carries an expiry. Silence past it is evidence against the claim, never proof.
- **absent** — no expectation declared; the safe default.

An expiry is a date whether the journal announced it ("the bus starts on the 20th") or the agent inferred it. Which of the two it was is not recorded, and either way the date lives in the expiry field, never in the caption.

**Expiring is not ending.** An edge past its expiry keeps its status; only the label changes. It may stay that way forever.

### Display states

Five states, computed at read time from expectation, expiry, recency and status:

| state | meaning |
|---|---|
| durable | probably still true |
| temporary, before expiry | recent, likely still true |
| temporary, past expiry | probably not true (an opinion, not a status) |
| ended | not true (a fact) |
| unmarked | go read the context |

They order edges by relevance and degrade gracefully: a wrong state moves an edge to a neighbouring bucket. Weight is the only salience signal.

## Refusals and outcomes

- **Refused, by mechanical check:** unknown ids, unknown entity references, empty captions or descriptions, a batch that contradicts itself, a caption that repeats an endpoint's caption, changing a relation's endpoints, direction or mutuality in place, changing an existing relation's caption, restating the caption of an ended relation, a `temporary` relation without an expiry.
- **Not refusable, because they need judgement:** past or future tense, expectation words in a caption, a single happening stated as a standing claim. The detector cannot tell `relaxed by` from a past-tense verb; these are instructions the agent follows, and the compile report shows what it wrote.
- **Accepted with an explicit outcome:** asserting a current relation, reviving an ended one by id, ending one, revising an expectation.
- A refused mutation is never partially applied.

A refusal is an answer, not a rejection: it says what was refused and which rule it broke, what to do instead, and the context that decides it — a restated ended relation comes back with the relation, the date it ended, and that reviving it by id is the way back. Refusals and outcomes go to the agent and into the compile report.

## Change log

**The log is part of the data model, not a debugging aid.** It is the append-only record of every mutation, with the day it belongs to and the event(s) that caused it: created, asserted, ended, revived, expectation revised, description changed.

- It is the **single home of evidence**: the graph stores identity and current values, the log stores history.
- Being load-bearing, it is **versioned**, and its `summary` is a human string nothing may parse.
- A consistency check recomputes the projection from the log and fails on drift.

## UI

`serve` — local server over a compiled graph. Three sections:

- **Left**: fulltext search over node text and relation captions; clicking a node centers it. With no query it lists the newest events.
- **Center**: the selected node with its incoming/outgoing edges only. Neighbours are ordered by recency and paginated. A neighbour connected in both directions is shown on both sides.
- **Several relations between the selected node and one neighbour** are collapsed into a single connector with a count badge (`×8`). Clicking the badge opens a focused view of just those two nodes with every relation shown in full on the edge.
- **Right**: details. For an entity, its relations come before its events; event rows in that list are clamped, the full text is one click away.

Rules:

- **Events are hidden by default.** A topbar toggle, `hide events`, is on when the app opens. While it is on, the left pane searches entities only — with no query it shows the muted line `events are hidden` in place of a list — and the centre graph shows entities only. The right pane always shows events, so a details row is the way into an event. The toggle is a view filter: no data changes.
- Search covers a node's caption and description and the captions of the relations touching it. A node matched only through a relation caption lists after those matched by their own text. Events surface on their own text only.
- Starts with no selection.
- Browser back and the in-app back button walk the navigation history.
- Breadcrumbs show the path taken: extended by graph navigation, reset by a pick in the left navigation; an event is shown as "Event" plus its id.
- Never abbreviate anything else. Summaries, captions and descriptions are always readable in full; the only exceptions are the clamped event rows in details, the `Event + id` breadcrumb and the `×N` relation-count badge in the graph, each one click from the full text.
- The history of a node includes the life cycle of its relations — asserted, ended, revived — on both endpoints.
- Every relation shows its display state. Edges past their expiry can be filtered and ordered.
- A **statistics page** aggregates the graph to find patterns: nodes connected by several edges, entities that co-occur without being connected, most mentioned vs most connected, ended and revived relationships, and how the display states are distributed.

## Out of scope (v1)

- Agent reasoning over the graph.
- Currently the compile agent sees no past events and no past entries. The catalogue is the agent's only memory of the journal; a retrieval tool the agent can call is the agreed fallback once it proves insufficient.
- Review queues, or any mechanism that acts on expired relations.
- Time travel / "as of date" views, timelines, snapshots.
- Entity kinds/types.
- Embedding- or fuzzy-based deduplication.
- Merging entities or relationships.
- Any UX beyond the bare browsing loop.
