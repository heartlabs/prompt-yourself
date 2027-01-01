# UI

*See also:* [Journal → Graph](./journal-graph.md)

## Layout

`serve` starts a local server over a compiled graph. The UI has a left pane, a center graph and a
right pane.

### Left pane

- The left pane offers a fulltext search over nodes, including the captions of their edges.
- When the human clicks a node in the left pane, the UI selects the node.
- When there is no query, the left pane lists the newest events. If events are hidden, the left pane
  says so instead.

### Center graph

- The center graph shows the selected node with its incoming and outgoing edges only.
- The center graph paginates the neighbours and orders them by their edges:
  1. by display state: durable, temporary, unmarked, expired, ended
  2. for the same display state, by weight, highest first
  3. for the same weight, by recency, newest first
- The center graph shows a neighbour connected in both directions on both sides.
- When several edges connect the selected node and one neighbour, the center graph collapses them
  into one connector per side, with a count badge.
- When the human clicks the badge, the UI opens a focused view of those two nodes and all edges
  between them.

### Right pane

- The right pane shows the details of the selected node.
- For an entity, the details include its edges, its events and the history of its edges.
- The history of an edge shows when the edge was created, asserted, ended and revived, and every
  expectation the edge has had.

## Hiding events

- A topbar toggle, `hide events`, hides events in the left pane and neighbouring events in the
  center graph. When the UI opens, the toggle is on.
- The right pane always shows events.

## Navigation

- The browser's back button and the in-app back button walk the navigation history.
- Breadcrumbs show the path taken. Graph navigation extends the path. Selecting a node in the
  left pane resets the path.

## Readable in full

- The UI always shows captions and descriptions in full, with three exceptions:
  - the event rows in the right pane
  - an event in the breadcrumbs, shown as "Event" plus its id
  - the count badge in the center graph
- Each exception is one click from the full text.

## Display states

- The UI shows the display state of every edge.
- The UI lets the human filter and order expired edges.

## Statistics page

The statistics page aggregates the graph to find patterns:

- entities connected by several edges
- entities that co-occur without being connected
- most mentioned vs most connected
- ended and revived edges
- how the display states are distributed
