/** A compiled graph as the UI gets it, without a server. */

import type { CompileReport } from '../../src/compile/report.ts';
import type { Compilation } from '../../src/graph/apply.ts';
import { startEntry } from '../../src/graph/apply.ts';
import { buildIndex } from '../../src/view/index.ts';
import type { GraphIndex } from '../../src/view/index.ts';
import { toPayload } from '../../src/view/payload.ts';
import type { Payload } from '../../src/view/payload.ts';
import { compilation, edge, edgesOf, send, withEntities } from './compilation.ts';

export function payloadOf({ graph, log }: Compilation, report: Partial<CompileReport> = {}): Payload {
  const dates = [...new Set([...graph.events.values()].map(({ date }) => date))];
  return toPayload({
    graph,
    log,
    entries: dates.map((date) => ({ date, path: `${date}.md`, content: `text of ${date}` })),
    report: {
      refusals: [],
      entries: [],
      counts: { events: graph.events.size, entities: graph.entities.size, edges: graph.edges.size, ended_edges: 0 },
      ...report,
    } as unknown as CompileReport,
  });
}

export function indexOf(run: Compilation, report?: Partial<CompileReport>): GraphIndex {
  return buildIndex(payloadOf(run, report));
}

export function edgeId(run: Compilation, caption: string): string {
  return edgesOf(run).find((item) => item.caption === caption)!.id;
}

/**
 * The author and five entities, each connected by one edge with another display state. "Dog" is
 * connected in both directions, and by several edges.
 */
export function sample(): Compilation {
  const run = compilation(['the first event, told in full length', 'the second event']);
  withEntities(run, 'Ended', 'Expired', 'Unmarked', 'Temporary', 'Durable', 'Dog');
  const second = { event_ids: [run.eventIds[1]!] };
  edge(run, 'Ended', 'lives in');
  edge(run, 'Expired', 'waits for', { expectation: 'temporary', until: '2026-06-10' });
  edge(run, 'Unmarked', 'likes');
  edge(run, 'Temporary', 'is expected to visit', { expectation: 'temporary', until: '2027-01-01' });
  edge(run, 'Durable', 'is born in', { expectation: 'durable' });
  edge(run, 'Dog', 'walks');
  edge(run, 'Dog', 'feeds', second);
  edge(run, 'Me', 'protects', { from: 'Dog' });
  send(run, { end_edges: [{ id: edgeId(run, 'lives in'), reason: 'I moved', ...second }] });
  startEntry(run, '2026-06-20', ['the newest event']);
  return run;
}
