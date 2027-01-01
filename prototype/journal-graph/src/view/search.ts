/** What the left pane lists. SPEC: ../../specs/ui.md → Left pane. */

import type { GraphIndex, ViewNode } from './index.ts';

export type SearchResult = {
  nodes: ViewNode[];
  /** All matches, also those beyond the limit. */
  total: number;
  /** The line above the list, or in its place when it is empty. */
  message: string;
};

const NEWEST_EVENTS = 25;
const MAX_MATCHES = 60;

export function search(index: GraphIndex, query: string, hideEvents: boolean): SearchResult {
  const wanted = query.trim().toLowerCase();
  if (!wanted) {
    if (hideEvents) return { nodes: [], total: 0, message: 'events are hidden' };
    const nodes = index.events.slice(-NEWEST_EVENTS).reverse().map(({ id }) => index.nodes.get(id)!);
    return { nodes, total: nodes.length, message: 'newest events' };
  }

  const ranked: { node: ViewNode; rank: number }[] = [];
  for (const node of index.nodes.values()) {
    if (hideEvents && node.kind === 'event') continue;
    const rank = rankOf(index, node, wanted);
    if (rank !== null) ranked.push({ node, rank });
  }
  ranked.sort((a, b) => a.rank - b.rank || titleOf(a.node).localeCompare(titleOf(b.node)));
  const total = ranked.length;
  const shown = total > MAX_MATCHES ? `, the first ${MAX_MATCHES} shown` : '';
  return {
    nodes: ranked.slice(0, MAX_MATCHES).map(({ node }) => node),
    total,
    message: total === 0 ? 'nothing found' : `${total} ${total === 1 ? 'match' : 'matches'}${shown}`,
  };
}

/** Its own text first; a node found only by the caption of one of its edges comes last. */
function rankOf(index: GraphIndex, node: ViewNode, wanted: string): number | null {
  const title = titleOf(node).toLowerCase();
  if (title.startsWith(wanted)) return 0;
  if (title.includes(wanted)) return 1;
  if (node.description.toLowerCase().includes(wanted)) return 2;
  const edges = index.edgesOf.get(node.id) ?? [];
  return edges.some((edge) => edge.caption.toLowerCase().includes(wanted)) ? 3 : null;
}

export function titleOf(node: ViewNode): string {
  return node.kind === 'event' ? node.date : node.caption;
}
