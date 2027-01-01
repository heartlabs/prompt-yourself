# Glossary

One row per term. The last column links the file that holds the binding definition and the rules.

| Term | Definition | Rules in |
|---|---|---|
| author | The person who wrote the journal. | [`journal-graph.md`](./journal-graph.md) |
| caption | The short text that names an entity or says what an edge between two entities states. | [`journal-graph.md`](./journal-graph.md) |
| change log | The append-only record of every change to the graph. | [`journal-graph.md`](./journal-graph.md) |
| compile agent | The LLM in every role of the compilation. | [`compilation.md`](./compilation.md) |
| compiler | The program that runs the compilation, checks changes to the graph and refuses those that break a rule. | [`compilation.md`](./compilation.md) |
| display state | How the UI marks an edge, derived from the edge. | [`journal-graph.md`](./journal-graph.md) |
| edge | A connection between two nodes: from an event to an entity, or between two entities. | [`journal-graph.md`](./journal-graph.md) |
| entity | A person, mood, object, place, concept, fantasy, anything. | [`journal-graph.md`](./journal-graph.md) |
| entry | One day's file of the journal. | [`compilation.md`](./compilation.md) |
| event | What happened, immutable and created once. | [`journal-graph.md`](./journal-graph.md) |
| expectation | How long a current edge is expected to hold. | [`journal-graph.md`](./journal-graph.md) |
| graph | The events, the read model, and the edges that connect the two. | [`journal-graph.md`](./journal-graph.md) |
| journal | A folder tree of markdown files that form one chronological record. | [`compilation.md`](./compilation.md) |
| node | An event or an entity. | [`journal-graph.md`](./journal-graph.md) |
| read model | Every entity and every edge between entities, at a point in time. | [`journal-graph.md`](./journal-graph.md) |
| recency | The date of the newest event that asserted an edge. | [`journal-graph.md`](./journal-graph.md) |
| strategy | How the journal is to be extracted, derived by the compile agent from a survey of the whole journal. | [`compilation.md`](./compilation.md) |
| weight | The number of events that have asserted an edge. | [`journal-graph.md`](./journal-graph.md) |
