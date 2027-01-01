/** The words and signs the UI uses for nodes, edges and display states. */

import { describeExpectation } from '../graph/check.ts';
import type { DisplayState, EdgeView } from '../graph/derive.ts';
import type { GraphIndex } from './index.ts';

export const STATE_GLYPH: Record<DisplayState, string> = {
  durable: '●',
  temporary: '◐',
  unmarked: '·',
  expired: '○',
  ended: '✕',
};

export const STATE_MEANING: Record<DisplayState, string> = {
  durable: 'Probably still true: a change would have been mentioned in the journal.',
  temporary: 'Likely still true: it is expected to resolve by a date that has not passed.',
  unmarked: 'Go read the context: neither the journal nor the nature of the statement gave a basis for an expectation.',
  expired: 'Probably not true: its date has passed, but no event ended it.',
  ended: 'Not true any more: an event ended it.',
};

/** The display state of an edge, with the date that belongs to it. */
export function stateLabel(edge: EdgeView): string {
  if (edge.ended) return `ended ${edge.ended.date}`;
  if (edge.expectation?.kind !== 'temporary') return edge.displayState;
  return edge.displayState === 'expired'
    ? `expired ${edge.expectation.until}`
    : describeExpectation(edge.expectation);
}

/** The name of a node: the caption of an entity, "Event" plus the id of an event. */
export function nodeName(index: GraphIndex, id: string): string {
  const node = index.nodes.get(id);
  if (!node) return id;
  return node.kind === 'event' ? `Event ${node.id}` : node.caption;
}

export function edgeName(index: GraphIndex, edge: Pick<EdgeView, 'from' | 'to' | 'caption' | 'bidirectional'>): string {
  return `${nodeName(index, edge.from)} ${edge.bidirectional ? '↔' : '→'} ${edge.caption} ${edge.bidirectional ? '↔' : '→'} ${nodeName(index, edge.to)}`;
}

/** One step of the breadcrumbs. */
export function crumbLabel(index: GraphIndex, id: string): string {
  const edge = index.edgeById.get(id);
  return edge ? edgeName(index, edge) : nodeName(index, id);
}
