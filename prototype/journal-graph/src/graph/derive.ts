/**
 * What the graph does not store. Weight, recency and whether an edge has ended come from the
 * change log, the display state from the edge. Nothing else derives them, so the compiler, the
 * report and the UI cannot disagree.
 */

import { edgeIdOf } from './changes.ts';
import type { Change } from './changes.ts';
import type { Edge, Graph } from './types.ts';

/** In the order of relevance. */
export const DISPLAY_STATES = ['durable', 'temporary', 'unmarked', 'expired', 'ended'] as const;
export type DisplayState = (typeof DISPLAY_STATES)[number];

export type EdgeView = Edge & {
  /** The events that asserted the edge, oldest first, each once. */
  assertedBy: string[];
  weight: number;
  /** Date of the newest event that asserted the edge. */
  recency: string;
  /** Absent on a current edge. */
  ended?: { eventId: string; date: string };
  displayState: DisplayState;
};

export function deriveEdges(graph: Graph, log: readonly Change[]): Map<string, EdgeView> {
  const assertedBy = new Map<string, Set<string>>();
  const endedBy = new Map<string, string>();
  for (const change of log) {
    const id = edgeIdOf(change);
    if (id === undefined) continue;
    if (change.op === 'edge.end') {
      endedBy.set(id, change.event_ids.at(-1)!);
      continue;
    }
    const events = assertedBy.get(id) ?? new Set();
    for (const eventId of change.event_ids) events.add(eventId);
    assertedBy.set(id, events);
    if (change.op === 'edge.revive') endedBy.delete(id);
  }

  const dateOf = (eventId: string): string => graph.events.get(eventId)?.date ?? '';
  const newest = newestDate(graph);
  const views = new Map<string, EdgeView>();
  for (const edge of graph.edges.values()) {
    const events = [...(assertedBy.get(edge.id) ?? [])];
    const eventId = endedBy.get(edge.id);
    const ended = eventId === undefined ? {} : { ended: { eventId, date: dateOf(eventId) } };
    views.set(edge.id, {
      ...edge,
      assertedBy: events,
      weight: events.length,
      recency: events.map(dateOf).reduce((latest, date) => (date > latest ? date : latest), ''),
      ...ended,
      displayState: displayStateOf(edge, eventId !== undefined, newest),
    });
  }
  return views;
}

/** The date of the newest event. An expectation is measured against it, never against today. */
export function newestDate(graph: Graph): string {
  let latest = '';
  for (const { date } of graph.events.values()) if (date > latest) latest = date;
  return latest;
}

/**
 * The date it compares with is an argument, and nothing in `src/graph/` reads a clock.
 *
 * COVERS: journal-graph.md "Today's date plays no part."
 */
function displayStateOf(edge: Edge, ended: boolean, newest: string): DisplayState {
  if (ended) return 'ended';
  if (!edge.expectation) return 'unmarked';
  if (edge.expectation.kind === 'durable') return 'durable';
  return edge.expectation.until < newest ? 'expired' : 'temporary';
}
