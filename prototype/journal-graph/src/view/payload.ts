/** What the server sends to the UI: an output folder as JSON, whose maps travel as lists. */

import type { Entry, Output } from '../compile/output.ts';
import type { CompileReport } from '../compile/report.ts';
import type { Change } from '../graph/changes.ts';
import { eventEdgeKey } from '../graph/types.ts';
import type { Edge, EntityNode, EventEdge, EventNode, Graph } from '../graph/types.ts';

export type Payload = {
  events: EventNode[];
  entities: EntityNode[];
  edges: Edge[];
  event_edges: EventEdge[];
  log: Change[];
  entries: Entry[];
  report: CompileReport;
};

export function toPayload({ graph, log, entries, report }: Output): Payload {
  return {
    events: [...graph.events.values()],
    entities: [...graph.entities.values()],
    edges: [...graph.edges.values()],
    event_edges: [...graph.eventEdges.values()],
    log,
    entries,
    report,
  };
}

export function graphOf(payload: Payload): Graph {
  const byId = <T extends { id: string }>(items: T[]) => new Map(items.map((item) => [item.id, item]));
  return {
    events: byId(payload.events),
    entities: byId(payload.entities),
    edges: byId(payload.edges),
    eventEdges: new Map(payload.event_edges.map((edge) => [eventEdgeKey(edge.from, edge.to), edge])),
  };
}
