/** The graph model. SPEC: ../../specs/journal-graph.md → Graph model. */

export type EventNode = {
  id: string;
  /** Date of the entry, YYYY-MM-DD. */
  date: string;
  description: string;
};

export type EntityNode = {
  id: string;
  caption: string;
  description: string;
};

/** How long a current edge is expected to hold. Absent on an edge without an expectation. */
export type Expectation = { kind: 'durable' } | { kind: 'temporary'; until: string };

/**
 * An edge between two entities. It has no field for a weight, a recency, an ending or a display state,
 * so the graph has no place to store one: `derive.ts` computes them.
 *
 * COVERS: journal-graph.md "The graph does not store these values."
 * COVERS: journal-graph.md "The **display state** of an edge is derived from the edge, never set or stored:"
 */
export type Edge = {
  id: string;
  from: string;
  to: string;
  caption: string;
  bidirectional: boolean;
  expectation?: Expectation;
};

/**
 * An edge from an event to an entity: the event touched the entity. It has two ends and no other field,
 * and it is stored apart from the edges that have more.
 *
 * COVERS: journal-graph.md "Of the two kinds, only an edge between two entities has a caption, a weight,
 * a recency, an expectation or a display state."
 */
export type EventEdge = {
  from: string;
  to: string;
};

export type Graph = {
  events: Map<string, EventNode>;
  entities: Map<string, EntityNode>;
  edges: Map<string, Edge>;
  /** By `eventEdgeKey`. */
  eventEdges: Map<string, EventEdge>;
};

export const AUTHOR_ID = 'ent_me';

export function eventEdgeKey(eventId: string, entityId: string): string {
  return `${eventId}->${entityId}`;
}

/** Where every compilation starts: the author exists before the first entry. */
export function initialGraph(): Graph {
  const author: EntityNode = {
    id: AUTHOR_ID,
    caption: 'Me',
    description: 'I am the author of this journal; everything in it is my own experience.',
  };
  return {
    events: new Map(),
    entities: new Map([[author.id, author]]),
    edges: new Map(),
    eventEdges: new Map(),
  };
}

export function sameExpectation(a: Expectation | undefined, b: Expectation | undefined): boolean {
  if (a?.kind !== b?.kind) return false;
  return a?.kind !== 'temporary' || b?.kind !== 'temporary' || a.until === b.until;
}

export function isValidDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const time = Date.parse(`${value}T00:00:00Z`);
  return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === value;
}
