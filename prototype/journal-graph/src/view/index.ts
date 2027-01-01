/** A compiled graph, indexed for the UI. */

import type { Entry } from '../compile/output.ts';
import type { CompileReport } from '../compile/report.ts';
import type { Change } from '../graph/changes.ts';
import { deriveEdges } from '../graph/derive.ts';
import type { EdgeView } from '../graph/derive.ts';
import type { EntityNode, EventNode } from '../graph/types.ts';
import { graphOf } from './payload.ts';
import type { Payload } from './payload.ts';

export type ViewNode = ({ kind: 'event' } & EventNode) | ({ kind: 'entity' } & EntityNode);

export type GraphIndex = {
  nodes: Map<string, ViewNode>;
  /** Oldest first. */
  events: EventNode[];
  entities: EntityNode[];
  /** The edges between entities. */
  edges: EdgeView[];
  edgeById: Map<string, EdgeView>;
  /** Entity id to its edges, in both directions. */
  edgesOf: Map<string, EdgeView[]>;
  /** Entity id to the events that touched it, newest first. */
  eventsOf: Map<string, EventNode[]>;
  /** Event id to the entities it touched. */
  entitiesOf: Map<string, EntityNode[]>;
  entryByDate: Map<string, Entry>;
  log: Change[];
  report: CompileReport;
};

export function buildIndex(payload: Payload): GraphIndex {
  const graph = graphOf(payload);
  const nodes = new Map<string, ViewNode>();
  for (const event of payload.events) nodes.set(event.id, { kind: 'event', ...event });
  for (const entity of payload.entities) nodes.set(entity.id, { kind: 'entity', ...entity });

  const edges = [...deriveEdges(graph, payload.log).values()];
  const edgesOf = new Map<string, EdgeView[]>();
  for (const edge of edges) {
    push(edgesOf, edge.from, edge);
    push(edgesOf, edge.to, edge);
  }

  const touchedBy = new Map<string, EntityNode[]>();
  for (const { from, to } of payload.event_edges) push(touchedBy, from, graph.entities.get(to)!);
  const eventsOf = new Map<string, EventNode[]>();
  for (const event of [...payload.events].reverse()) {
    for (const entity of touchedBy.get(event.id) ?? []) push(eventsOf, entity.id, event);
  }

  return {
    nodes,
    events: payload.events,
    entities: payload.entities,
    edges,
    edgeById: new Map(edges.map((edge) => [edge.id, edge])),
    edgesOf,
    eventsOf,
    entitiesOf: touchedBy,
    entryByDate: new Map(payload.entries.map((entry) => [entry.date, entry])),
    log: payload.log,
    report: payload.report,
  };
}

function push<T>(lists: Map<string, T[]>, key: string, item: T): void {
  const list = lists.get(key);
  if (list) list.push(item);
  else lists.set(key, [item]);
}

export function isKnown(index: GraphIndex, id: string): boolean {
  return index.nodes.has(id) || index.edgeById.has(id);
}

/** The entity at the other end of an edge. */
export function otherEnd(edge: EdgeView, id: string): string {
  return edge.from === id ? edge.to : edge.from;
}
