/** Rebuilds a graph from its change log, and compares. SPEC: ../../specs/journal-graph.md → Change log. */

import { apply } from './apply.ts';
import type { Change } from './changes.ts';
import { initialGraph } from './types.ts';
import type { Graph } from './types.ts';

export function replay(log: readonly Change[]): Graph {
  const graph = initialGraph();
  for (const change of log) apply(graph, change);
  return graph;
}

/** Every difference between the graph and what its change log gives. Empty when they agree. */
export function differences(graph: Graph, log: readonly Change[]): string[] {
  let expected: Graph;
  try {
    expected = replay(log);
  } catch (error) {
    return [`the change log cannot be replayed: ${(error as Error).message}`];
  }
  return (['events', 'entities', 'edges', 'eventEdges'] as const).flatMap((part) =>
    compare(part, graph[part] as Map<string, unknown>, expected[part] as Map<string, unknown>),
  );
}

function compare(part: string, actual: Map<string, unknown>, expected: Map<string, unknown>): string[] {
  const found: string[] = [];
  for (const [id, item] of expected) {
    if (!actual.has(id)) found.push(`${part}: ${id} is in the change log but not in the graph`);
    else if (canonical(actual.get(id)) !== canonical(item)) {
      found.push(`${part}: ${id} is ${canonical(actual.get(id))} in the graph, the change log gives ${canonical(item)}`);
    }
  }
  for (const id of actual.keys()) {
    if (!expected.has(id)) found.push(`${part}: ${id} is in the graph but not in the change log`);
  }
  return found;
}

/** JSON with sorted keys, so that the order of the keys does not count. */
function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) =>
    item && typeof item === 'object' && !Array.isArray(item)
      ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b)))
      : item,
  );
}
