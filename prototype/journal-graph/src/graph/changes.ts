/** The change log: every change to the graph, in order. SPEC: ../../specs/journal-graph.md → Change log. */

import type { Edge, EntityNode, EventNode, Expectation } from './types.ts';

/**
 * Everything that can happen to a graph. No kind of change alters an event, and none gives an existing
 * edge another caption, entity or direction.
 *
 * COVERS: journal-graph.md "An event is immutable and created once."
 * COVERS: journal-graph.md "Changed meaning is a new edge."
 */
export type ChangeBody =
  | { op: 'event.create'; event: EventNode }
  | { op: 'entity.create'; entity: EntityNode }
  /** `reason` is absent when the compile agent gave none. */
  | { op: 'entity.update'; entity_id: string; reason?: string; caption?: string; description?: string }
  /** The first assertion. */
  | { op: 'edge.create'; edge: Edge }
  /** `expectation` is absent when it stays as it is, and null when the edge loses it. */
  | { op: 'edge.assert'; edge_id: string; expectation?: Expectation | null }
  | { op: 'edge.end'; edge_id: string; reason?: string }
  | { op: 'edge.revive'; edge_id: string; expectation?: Expectation };

export type ChangeOrigin = {
  seq: number;
  /** Date of the entry. */
  date: string;
  /** 0 is the first attempt at the entry, 1 to 3 are the further rounds. */
  round: number;
  /** The events that caused the change. The creation of an event names the event itself. */
  event_ids: string[];
};

export type Change = ChangeOrigin & ChangeBody;

/** The edge a change is about, if it is about one. */
export function edgeIdOf(change: ChangeBody): string | undefined {
  if (change.op === 'edge.create') return change.edge.id;
  return 'edge_id' in change ? change.edge_id : undefined;
}

/** The entity a change is about, if it is about one. */
export function entityIdOf(change: ChangeBody): string | undefined {
  if (change.op === 'entity.create') return change.entity.id;
  return change.op === 'entity.update' ? change.entity_id : undefined;
}
