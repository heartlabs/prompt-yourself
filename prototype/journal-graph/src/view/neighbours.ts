/** What the center graph shows around the selected node. SPEC: ../../specs/ui.md → Center graph. */

import { DISPLAY_STATES } from '../graph/derive.ts';
import type { DisplayState, EdgeView } from '../graph/derive.ts';
import { otherEnd } from './index.ts';
import type { GraphIndex, ViewNode } from './index.ts';

export type Side = 'left' | 'right';

/** A neighbour on one side. One that is connected in both directions is there once per side. */
export type Neighbour = {
  key: string;
  node: ViewNode;
  side: Side;
  /** The edges of this side, in order. None when the connection is an edge from an event. */
  edges: EdgeView[];
};

export type Filter = { hideEvents: boolean; showEnded: boolean };

/** By display state, then by weight, then by recency. */
export function compareEdges(a: EdgeView, b: EdgeView): number {
  return compareRank(rankOf([a]), rankOf([b]));
}

type Rank = { state: number; weight: number; recency: string };

/** Several edges rank by their best display state, highest weight and newest recency. */
function rankOf(edges: EdgeView[]): Rank {
  return {
    state: Math.min(...edges.map((edge) => DISPLAY_STATES.indexOf(edge.displayState))),
    weight: Math.max(...edges.map((edge) => edge.weight)),
    recency: edges.map((edge) => edge.recency).reduce((latest, date) => (date > latest ? date : latest)),
  };
}

function compareRank(a: Rank, b: Rank): number {
  return a.state - b.state || b.weight - a.weight || b.recency.localeCompare(a.recency);
}

export function bestState(edges: EdgeView[]): DisplayState {
  return DISPLAY_STATES[rankOf(edges).state]!;
}

/** Incoming edges are on the left, outgoing and bidirectional ones on the right. */
export function neighboursOf(index: GraphIndex, id: string, filter: Filter): Record<Side, Neighbour[]> {
  const sides: Record<Side, Map<string, Neighbour>> = { left: new Map(), right: new Map() };
  for (const edge of index.edgesOf.get(id) ?? []) {
    if (edge.ended && !filter.showEnded) continue;
    const side = edge.from === id || edge.bidirectional ? 'right' : 'left';
    const otherId = otherEnd(edge, id);
    const known = sides[side].get(otherId);
    if (known) known.edges.push(edge);
    else sides[side].set(otherId, { key: `${side}:${otherId}`, node: index.nodes.get(otherId)!, side, edges: [edge] });
  }
  const ordered = (side: Side): Neighbour[] =>
    [...sides[side].values()]
      .map((neighbour) => ({ ...neighbour, edges: neighbour.edges.sort(compareEdges) }))
      .sort((a, b) => compareRank(rankOf(a.edges), rankOf(b.edges)));

  // An edge from an event has no display state to order by, so these come after the others.
  const plain = (side: Side, ids: string[]): Neighbour[] =>
    ids.map((otherId) => ({ key: `${side}:${otherId}`, node: index.nodes.get(otherId)!, side, edges: [] }));
  const events = filter.hideEvents ? [] : (index.eventsOf.get(id) ?? []);
  const entities = index.entitiesOf.get(id) ?? [];
  return {
    left: [...ordered('left'), ...plain('left', events.map((event) => event.id))],
    right: [...ordered('right'), ...plain('right', entities.map((entity) => entity.id))],
  };
}

/** Every edge between two nodes, in both directions. */
export function edgesBetween(index: GraphIndex, a: string, b: string, filter: Pick<Filter, 'showEnded'>): EdgeView[] {
  return (index.edgesOf.get(a) ?? [])
    .filter((edge) => otherEnd(edge, a) === b && (filter.showEnded || !edge.ended))
    .sort(compareEdges);
}

export type Page<T> = { items: T[]; page: number; pages: number; from: number; to: number; total: number };

/** One page of a list, counted from 0. A page that does not exist (any more) becomes the last one. */
export function pageOf<T>(all: T[], wanted: number, size: number): Page<T> {
  const pages = Math.max(1, Math.ceil(all.length / size));
  const page = Math.min(Math.max(wanted, 0), pages - 1);
  const items = all.slice(page * size, (page + 1) * size);
  return { items, page, pages, from: page * size + 1, to: page * size + items.length, total: all.length };
}
