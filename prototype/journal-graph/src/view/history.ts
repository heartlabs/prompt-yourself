/** The history of a node or an edge, read from the change log. SPEC: ../../specs/ui.md → Right pane. */

import type { Change } from '../graph/changes.ts';
import { describeExpectation } from '../graph/check.ts';
import { initialGraph } from '../graph/types.ts';
import type { GraphIndex } from './index.ts';
import { edgeName } from './labels.ts';

export type HistoryRow = {
  seq: number;
  date: string;
  action: 'created' | 'changed' | 'asserted' | 'ended' | 'revived';
  /** The entity or edge the change is about. */
  id: string;
  subject: string;
  /** What the change set: an expectation, a new caption or description, the reason of an ending. */
  details: string[];
  eventIds: string[];
};

/** The changes to a node and to its edges, or to an edge. Newest first. */
export function historyOf(index: GraphIndex, id: string): HistoryRow[] {
  return rows(index).filter((row) => {
    const edge = index.edgeById.get(row.id);
    return row.id === id || edge?.from === id || edge?.to === id;
  });
}

/** The changes an event caused, apart from its own creation. Newest first. */
export function causedBy(index: GraphIndex, eventId: string): HistoryRow[] {
  return rows(index).filter((row) => row.eventIds.includes(eventId));
}

function rows(index: GraphIndex): HistoryRow[] {
  /** The caption of every entity at the point the log has reached. */
  const captions = new Map([...initialGraph().entities.values()].map(({ id, caption }) => [id, caption]));
  return index.log.flatMap((change) => rowOf(index, change, captions) ?? []).reverse();
}

function rowOf(index: GraphIndex, change: Change, captions: Map<string, string>): HistoryRow | null {
  const row = (action: HistoryRow['action'], id: string, subject: string, details: string[] = []): HistoryRow => ({
    seq: change.seq,
    date: change.date,
    action,
    id,
    subject,
    details,
    eventIds: change.event_ids,
  });
  const edge = (action: HistoryRow['action'], id: string, details: string[] = []): HistoryRow =>
    row(action, id, edgeName(index, index.edgeById.get(id)!), details);

  switch (change.op) {
    case 'event.create':
      return null;
    case 'entity.create': {
      const { id, caption, description } = change.entity;
      captions.set(id, caption);
      return row('created', id, caption, [description]);
    }
    case 'entity.update': {
      const { entity_id: id, caption, description } = change;
      const before = captions.get(id)!;
      captions.set(id, caption ?? before);
      return row('changed', id, before, [
        ...(caption === undefined ? [] : [`caption → "${caption}"`]),
        ...(description === undefined ? [] : [`description → "${description}"`]),
      ]);
    }
    case 'edge.create':
      return edge('created', change.edge.id, [describeExpectation(change.edge.expectation)]);
    case 'edge.assert':
      return edge(
        'asserted',
        change.edge_id,
        change.expectation === undefined ? [] : [`now ${describeExpectation(change.expectation)}`],
      );
    case 'edge.end':
      return edge('ended', change.edge_id, change.reason ? [change.reason] : []);
    case 'edge.revive':
      return edge('revived', change.edge_id, [describeExpectation(change.expectation)]);
  }
}
