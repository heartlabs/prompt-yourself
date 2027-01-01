# Journal → Graph

## Context

Two long-term goals:

1. An agent can reason about a very large journal without loading it into context.
2. A human can browse the journal as a graph, node by node, to get new insights or to see how an
   agent would understand it.

This prototype targets goal 2 only, and is also a devtool for inspecting graphs.

Out of scope for this version:

- Agent reasoning over the graph.
- A retrieval tool for the compile agent.
- Acting on expired edges, for example with a review queue.
- Time travel / "as of date" views, timelines, snapshots.
- Entity kinds/types.
- Embedding- or fuzzy-based deduplication.
- Merging entities or edges.
- Any UX beyond browsing and the statistics page.

The read model is not universal truth: the next entry can change it.

When the compile agent updates the read model, it sees no past events and no past entries. The read
model is then its only memory of what came before.

*See also:* [Compilation](./compilation.md)

*See also:* [UI](./ui.md)

*See also:* [Glossary](./glossary.md)

## Graph model

- The **graph** consists of the events, the read model, and the edges that connect the two.
- The **read model** is every entity and every edge between entities, at a point in time.

### Nodes

A **node** is an event or an entity.

- **Event** — what happened, with a date and a short description. An event is immutable and created
  once.
- **Entity** — a person, mood, object, place, concept, fantasy, anything. An entity has a
  **caption**, which names the entity, and a short description.
- An entity's caption uses parentheses for disambiguation.
  *Example:* `Birds (Movie)` vs `Birds (Animal)`.
- **Author** — the person who wrote the journal, the first-person "I". There is always exactly one
  entity for the author.

### Edges

An **edge** connects two nodes. There are two kinds:

- An edge from an event to an entity only says that the event touched the entity. The compiler writes
  this edge to every entity the event created or updated, and to both entities of every edge the
  event asserted or ended.
- An edge between two entities states one thing about them in its caption. The compile agent writes
  these edges.

Of the two kinds, only an edge between two entities has a caption, a weight, a recency, an
expectation or a display state. Only such an edge can end. A rule about an edge with any of these
properties therefore means an edge between two entities.

- `A → B`, `B → A`, and `A ↔ B` are three different edges, even with the same caption, each with its
  own weight.
- An event **asserts** an edge when the event shows that the edge holds. The first assertion creates
  the edge.
- **Weight** — the number of events that have asserted the edge.
- **Recency** — the date of the newest of those events.

### Current and ended edges

An edge is either current or ended.

- A **current** edge may have an **expectation**, which says how long the edge is expected to hold:
  - **durable** — lasting; a change would have been mentioned in the journal.
  - **temporary** — expected to resolve by a date. The compile agent MUST give the date, either
    announced in the journal ("the bus starts on the 20th") or inferred.
- An **ended** edge has the event that ended the edge, and no expectation.
- Asserting an ended edge **revives** the edge: the same edge is current again and keeps the events
  that asserted the edge before.
- When the compile agent creates or revives an edge, the compile agent decides the expectation anew.
- The compile agent SHOULD base an expectation on evidence in the journal or on the nature of what the
  edge states. Without such a basis, the edge has no expectation.
  *Why:* A journal rarely says that something will last, so lasting edges would stay unmarked.
  *Example:* `Me --is married to--> Ana` is durable in most cultures. `Me --feels tired of--> Work` has
  no expectation, unless the journal shows a constant predicament.
- When an event asserts an expired edge, the compile agent SHOULD set the expectation anew.
  *Why:* The event has proven the old date wrong.

### Display state

The **display state** of an edge is derived from the edge, never set or stored:

| edge | display state | meaning |
|---|---|---|
| current, durable | durable | probably still true |
| current, temporary, date not passed | temporary | likely still true |
| current, temporary, date passed | expired | probably not true (an opinion) |
| current, no expectation | unmarked | go read the context |
| ended | ended | not true (a fact) |

The date has passed when it is earlier than the date of the newest event in the graph. Today's date
plays no part.

### Change log

- The **change log** is the append-only record of every change to the graph. For each change, the
  change log holds the date of the entry and the event(s) that caused the change.
- The compiler derives weight, recency and whether an edge has ended from the change log. The graph
  does not store these values.
- A consistency check recomputes the graph from the change log and fails on drift.

## Semantics

### Entities and events

- The compile agent SHOULD write events in English and in the first person, regardless of the
  journal's language.
  *Why:* One language and one voice keep the graph readable and searchable as a whole.
- The compile agent SHOULD write an entity description as a compact, first-person definition of what
  the thing is and why it matters to the author.
  *Why:* The description is what a reader learns about the entity without reading its events.
- In an entity description, the compile agent SHOULD NOT restate the newest event, tell a history of
  what happened or favour new events.
  *Why:* The events already hold what happened.
- The compile agent SHOULD NOT put dates or one-off details in an entity description, except when
  the entity *is* a dated occasion ("Tom's birthday").
  *Why:* Such a detail belongs to one event, not to what the thing means.
- Only when the entry changes what the thing means, the compile agent SHOULD update the entity
  description.
  *Why:* Momentary state would otherwise overwrite enduring meaning.

### Life of an edge

- An edge holds from the event that makes it true until an event makes it false.
- Silence never ends an edge.
  *Why:* Silence is at most evidence against an edge, never proof.
- When the journal hints that an edge stopped holding but does not say so, the compile agent SHOULD
  NOT end the edge.
  *Why:* Ending is a confident statement.
- The compile agent MUST NOT change the caption, entities or direction of an existing edge, not even
  to fix a typo. Changed meaning is a new edge.
  *Why:* An edit in place would reattribute past events to words the journal never used.
- The compile agent SHOULD NOT write a single happening as an edge.
  *Why:* A single happening is an event.
- The compile agent SHOULD NOT write an edge that negates another edge.
  *Why:* The ended edge already says that it no longer holds.
  *Example:* After "she moved out", `lives with` is ended and reads as "used to live with"; there is
  no `lives no longer with`.

### Captions of edges

- The compile agent SHOULD write a caption as a present-tense predicate phrase. The two entities
  supply subject and object.
  *Why:* The edge is current or ended, so the caption needs no other tense.
  *Example:* `Me --invests in--> Pottery`.
- The compile agent MUST NOT repeat the caption of either entity in the caption of their edge.
- The compile agent MAY name other entities in a caption as prose, without connecting them to the
  edge.
  *Example:* `Me --drives Ana to--> School`.
- The compile agent SHOULD NOT put an expectation in a caption: no dates, no "for now", no
  "temporarily", no "expected to".
  *Why:* The edge's expectation carries that.
- The compile agent SHOULD write a future fact as something expected now, `is expected to move to`,
  with a temporary expectation until the date. This wording is the only exception to the ban on
  "expected to".
  *Why:* A caption states what holds now, and what holds now is the anticipation.
