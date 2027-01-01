/** What the statistics page shows. SPEC: ../../specs/ui.md → Statistics page. */

import { DISPLAY_STATES } from '../graph/derive.ts';
import type { DisplayState, EdgeView } from '../graph/derive.ts';
import type { EntityNode } from '../graph/types.ts';
import type { GraphIndex } from './index.ts';
import { edgeName } from './labels.ts';
import { compareEdges } from './neighbours.ts';

const pairKey = (a: string, b: string): string => [a, b].sort().join('\u0000');

export type SeveralEdges = { key: string; a: string; b: string; edges: EdgeView[]; recency: string };

/** Entities connected by several edges, in any direction. */
export function severalEdges(index: GraphIndex): SeveralEdges[] {
  const pairs = new Map<string, EdgeView[]>();
  for (const edge of index.edges) {
    const key = pairKey(edge.from, edge.to);
    pairs.set(key, [...(pairs.get(key) ?? []), edge]);
  }
  return [...pairs]
    .filter(([, edges]) => edges.length > 1)
    .map(([key, edges]) => ({
      key,
      a: edges[0]!.from,
      b: edges[0]!.to,
      edges: edges.sort(compareEdges),
      recency: edges.map((edge) => edge.recency).sort().at(-1)!,
    }))
    .sort((a, b) => b.edges.length - a.edges.length)
    .slice(0, 30);
}

export type CoOccurrence = { key: string; a: string; b: string; events: number };

/** Entities that at least three events touched together, without any edge between them. */
export function coOccurring(index: GraphIndex): CoOccurrence[] {
  const connected = new Set(index.edges.map((edge) => pairKey(edge.from, edge.to)));
  const counts = new Map<string, number>();
  for (const entities of index.entitiesOf.values()) {
    entities.forEach((a, at) => {
      for (const b of entities.slice(at + 1)) {
        const key = pairKey(a.id, b.id);
        if (!connected.has(key)) counts.set(key, (counts.get(key) ?? 0) + 1);
      }
    });
  }
  return [...counts]
    .filter(([, events]) => events >= 3)
    .map(([key, events]) => {
      const [a, b] = key.split('\u0000') as [string, string];
      return { key, a, b, events };
    })
    .sort((a, b) => b.events - a.events)
    .slice(0, 25);
}

export type Mentioned = { entity: EntityNode; events: number; edges: number };

/** The entities with the largest gap between the events that touch them and their current edges. */
export function mentionedAndConnected(index: GraphIndex): Mentioned[] {
  return index.entities
    .map((entity) => ({
      entity,
      events: index.eventsOf.get(entity.id)?.length ?? 0,
      edges: (index.edgesOf.get(entity.id) ?? []).filter((edge) => !edge.ended).length,
    }))
    .filter((row) => row.events > 0)
    .sort((a, b) => b.events - b.edges - (a.events - a.edges))
    .slice(0, 15);
}

export type Revival = {
  seq: number;
  edge: EdgeView;
  ended: { date: string; eventIds: string[] };
  revived: { date: string; eventIds: string[] };
};

/** Every revival with the ending it undid, newest first. */
export function revivals(index: GraphIndex): Revival[] {
  const endings = new Map<string, Revival['ended']>();
  const found: Revival[] = [];
  for (const { seq, date, event_ids: eventIds, ...change } of index.log) {
    if (change.op === 'edge.end') endings.set(change.edge_id, { date, eventIds });
    if (change.op !== 'edge.revive') continue;
    found.push({
      seq,
      edge: index.edgeById.get(change.edge_id)!,
      ended: endings.get(change.edge_id)!,
      revived: { date, eventIds },
    });
  }
  return found.reverse();
}

export function endedEdges(index: GraphIndex): EdgeView[] {
  return index.edges.filter((edge) => edge.ended).sort((a, b) => b.ended!.date.localeCompare(a.ended!.date));
}

export type StateCount = { state: DisplayState; count: number; share: string };

/** How the display states are distributed, in the order of relevance. */
export function stateCounts(index: GraphIndex): StateCount[] {
  return DISPLAY_STATES.map((state) => {
    const count = index.edges.filter((edge) => edge.displayState === state).length;
    return { state, count, share: percent(count, index.edges.length) };
  });
}

export type EdgeOrder = 'date' | 'weight' | 'recency';
export type EdgeQuery = { state: DisplayState | 'all'; text: string; order: EdgeOrder };
export const EXPIRED_EDGES: EdgeQuery = { state: 'expired', text: '', order: 'date' };

/** The date the display state of an edge depends on: when it expires, expired or ended. */
export function stateDate(edge: EdgeView): string {
  if (edge.ended) return edge.ended.date;
  return edge.expectation?.kind === 'temporary' ? edge.expectation.until : '';
}

/** The edges of a display state whose captions hold the text. Newest or heaviest first. */
export function queryEdges(index: GraphIndex, { state, text, order }: EdgeQuery): EdgeView[] {
  const wanted = text.trim().toLowerCase();
  const compare: Record<EdgeOrder, (a: EdgeView, b: EdgeView) => number> = {
    date: (a, b) => stateDate(b).localeCompare(stateDate(a)),
    weight: (a, b) => b.weight - a.weight,
    recency: (a, b) => b.recency.localeCompare(a.recency),
  };
  return index.edges
    .filter((edge) => state === 'all' || edge.displayState === state)
    .filter((edge) => edgeName(index, edge).toLowerCase().includes(wanted))
    .sort(compare[order]);
}

/** Captions of edges by how many edges use them. */
export function captionCounts(index: GraphIndex): { caption: string; count: number; share: string }[] {
  return countBy(index.edges.map((edge) => edge.caption))
    .slice(0, 18)
    .map(([caption, count]) => ({ caption, count, share: percent(count, index.edges.length) }));
}

export function eventsPerMonth(index: GraphIndex): [month: string, count: number][] {
  return countBy(index.events.map((event) => event.date.slice(0, 7))).sort(([a], [b]) => a.localeCompare(b));
}

export function refusalCounts(index: GraphIndex): [code: string, count: number][] {
  return countBy(index.report.refusals.map((refusal) => refusal.code));
}

export function totals(index: GraphIndex): [label: string, value: number][] {
  return [
    ['events', index.events.length],
    ['entities', index.entities.length],
    ['current edges', index.edges.filter((edge) => !edge.ended).length],
    ['ended edges', index.edges.filter((edge) => edge.ended).length],
    ['events that touch no entity', index.events.filter((event) => !index.entitiesOf.has(event.id)).length],
    ['entities no event touched', index.entities.filter((entity) => !index.eventsOf.has(entity.id)).length],
    ['refusals', index.report.refusals.length],
    ['further rounds', index.report.entries.reduce((sum, entry) => sum + entry.further_rounds, 0)],
  ];
}

/** Most frequent first. */
function countBy(values: string[]): [string, number][] {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1]);
}

function percent(count: number, total: number): string {
  return total === 0 ? '0%' : `${Math.round((count / total) * 100)}%`;
}
