/** The one writer: nothing else alters a graph. The compiler and the replay both use it. */

import type { Change, ChangeBody } from './changes.ts';
import { eventEdgeKey } from './types.ts';
import type { Edge, EntityNode, Graph } from './types.ts';

export function apply(graph: Graph, change: Change): void {
  for (const entityId of alter(graph, change)) {
    for (const eventId of change.event_ids) {
      if (!graph.events.has(eventId)) throw new Error(`change ${change.seq} names the unknown event ${eventId}`);
      graph.eventEdges.set(eventEdgeKey(eventId, entityId), { from: eventId, to: entityId });
    }
  }
}

/** Alters the graph and returns the entities the change touches. */
function alter(graph: Graph, change: Change): string[] {
  const edge = (id: string): Edge => known(graph.edges, id, change);
  switch (change.op) {
    case 'event.create':
      add(graph.events, change.event, change);
      return [];
    case 'entity.create':
      add(graph.entities, change.entity, change);
      return [change.entity.id];
    case 'entity.update': {
      const entity: EntityNode = known(graph.entities, change.entity_id, change);
      graph.entities.set(entity.id, {
        ...entity,
        caption: change.caption ?? entity.caption,
        description: change.description ?? entity.description,
      });
      return [entity.id];
    }
    case 'edge.create':
      known(graph.entities, change.edge.from, change);
      known(graph.entities, change.edge.to, change);
      add(graph.edges, change.edge, change);
      return [change.edge.from, change.edge.to];
    case 'edge.assert': {
      const { expectation, ...rest } = edge(change.edge_id);
      const next = change.expectation === undefined ? expectation : change.expectation;
      graph.edges.set(rest.id, next ? { ...rest, expectation: next } : rest);
      return [rest.from, rest.to];
    }
    case 'edge.end': {
      const { expectation: _removed, ...rest } = edge(change.edge_id);
      graph.edges.set(rest.id, rest);
      return [rest.from, rest.to];
    }
    case 'edge.revive': {
      const { expectation: _old, ...rest } = edge(change.edge_id);
      graph.edges.set(rest.id, change.expectation ? { ...rest, expectation: change.expectation } : rest);
      return [rest.from, rest.to];
    }
  }
}

function add<T extends { id: string }>(items: Map<string, T>, item: T, change: Change): void {
  if (items.has(item.id)) throw new Error(`change ${change.seq} creates ${item.id} a second time`);
  items.set(item.id, item);
}

function known<T>(items: Map<string, T>, id: string, change: Change): T {
  const item = items.get(id);
  if (!item) throw new Error(`change ${change.seq} is about ${id}, which does not exist`);
  return item;
}

/** A graph under compilation, with everything a change to it needs. */
export type Compilation = {
  graph: Graph;
  log: Change[];
  /** Date of the entry being compiled. */
  date: string;
  round: number;
  /** The events of the entry: the only ones a change may name. */
  eventIds: string[];
};

export function compilationOf(graph: Graph): Compilation {
  return { graph, log: [], date: '', round: 0, eventIds: [] };
}

/** Writes a change to the log and applies it. */
export function record(compilation: Compilation, body: ChangeBody, eventIds: string[]): void {
  const { graph, log, date, round } = compilation;
  const change: Change = { seq: log.length + 1, date, round, event_ids: eventIds, ...body };
  apply(graph, change);
  log.push(change);
}

/** Starts an entry: creates its events, which are then the only ones a change may name. */
export function startEntry(compilation: Compilation, date: string, descriptions: string[]): void {
  compilation.date = date;
  compilation.round = 0;
  compilation.eventIds = [];
  descriptions.forEach((description, index) => {
    const id = `ev_${date}_${String(index + 1).padStart(2, '0')}`;
    record(compilation, { op: 'event.create', event: { id, date, description } }, [id]);
    compilation.eventIds.push(id);
  });
}
