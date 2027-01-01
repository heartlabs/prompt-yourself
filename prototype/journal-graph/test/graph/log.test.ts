import assert from 'node:assert/strict';
import { startEntry } from '../../src/graph/apply.ts';
import type { Compilation } from '../../src/graph/apply.ts';
import { differences, replay } from '../../src/graph/replay.ts';
import { covers, plainTest, specTest } from '../support/spec-test.ts';
import { compilation, edge, onlyEdge, send, withEntities } from '../support/compilation.ts';

/** Every kind of change, over two entries. */
function fullRun(): Compilation {
  const run = compilation(['I try pottery', 'it helps']);
  withEntities(run, 'Pottery');
  edge(run, 'Pottery', 'tries', { expectation: 'temporary', until: '2026-06-10' });
  run.round = 1;
  edge(run, 'Pottery', 'tries', { event_ids: [run.eventIds[1]!], expectation: 'durable' });
  startEntry(run, '2026-06-20', ['I stopped', 'I am back']);
  const { id } = onlyEdge(run);
  send(run, { end_edges: [{ id, reason: 'too expensive', event_ids: [run.eventIds[0]!] }] });
  send(run, { revive_edges: [{ id, event_ids: [run.eventIds[1]!] }] });
  send(run, {
    changed_entities: [{ id: 'ent_pottery', reason: 'it helps now', description: 'it calms me', event_ids: [run.eventIds[1]!] }],
  });
  return run;
}

specTest(
  'the change log holds every change with the date of its entry and its events',
  [
    covers(
      'journal-graph.md',
      'The **change log** is the append-only record of every change to the graph.',
      'For each change, the change log holds the date of the entry and the event(s) that caused the change.',
    ),
  ],
  () => {
    const run = fullRun();
    assert.deepEqual(run.log.map(({ op, date, round, event_ids }) => [op, date, round, ...event_ids]), [
      ['event.create', '2026-06-04', 0, 'ev_2026-06-04_01'],
      ['event.create', '2026-06-04', 0, 'ev_2026-06-04_02'],
      ['entity.create', '2026-06-04', 0, 'ev_2026-06-04_01'],
      ['edge.create', '2026-06-04', 0, 'ev_2026-06-04_01'],
      ['edge.assert', '2026-06-04', 1, 'ev_2026-06-04_02'],
      ['event.create', '2026-06-20', 0, 'ev_2026-06-20_01'],
      ['event.create', '2026-06-20', 0, 'ev_2026-06-20_02'],
      ['edge.end', '2026-06-20', 0, 'ev_2026-06-20_01'],
      ['edge.revive', '2026-06-20', 0, 'ev_2026-06-20_02'],
      ['entity.update', '2026-06-20', 0, 'ev_2026-06-20_02'],
    ]);
    assert.deepEqual(run.log.map(({ seq }) => seq), run.log.map((_, index) => index + 1));
    // Append-only: a later change leaves the earlier ones as they were.
    const before = structuredClone(run.log);
    withEntities(run, 'Aaron');
    assert.deepEqual(run.log.slice(0, before.length), before);
  },
);

specTest(
  'the graph does not store weight, recency or an ending',
  [
    covers(
      'journal-graph.md',
      'The compiler derives weight, recency and whether an edge has ended from the change log.',
      'The graph does not store these values.',
    ),
  ],
  () => {
    const run = fullRun();
    const [stored] = run.graph.edges.values();
    assert.deepEqual(Object.keys(stored!).sort(), ['bidirectional', 'caption', 'from', 'id', 'to']);
    const derived = onlyEdge(run);
    assert.deepEqual([derived.weight, derived.recency, derived.ended], [3, '2026-06-20', undefined]);
  },
);

specTest(
  'the change log rebuilds the graph, and every drift is found',
  [covers('journal-graph.md', 'A consistency check recomputes the graph from the change log and fails on drift.')],
  () => {
    const run = fullRun();
    assert.deepEqual(replay(run.log), run.graph);
    assert.deepEqual(differences(run.graph, run.log), []);

    const { id } = onlyEdge(run);
    const drifts: [string, (graph: Compilation['graph']) => void][] = [
      ['altered', (graph) => graph.edges.set(id, { ...graph.edges.get(id)!, caption: 'tried' })],
      ['missing', (graph) => graph.entities.delete('ent_pottery')],
      ['added', (graph) => graph.events.set('ev_x', { id: 'ev_x', date: '2026-06-04', description: 'x' })],
      ['missing edge from an event', (graph) => graph.eventEdges.delete('ev_2026-06-20_01->ent_me')],
    ];
    for (const [title, drift] of drifts) {
      const graph = structuredClone(run.graph);
      drift(graph);
      assert.equal(differences(graph, run.log).length, 1, title);
    }
    assert.match(differences(run.graph, run.log.slice(1))[0]!, /cannot be replayed/);
  },
);

plainTest('the order of the keys is no difference', () => {
  const run = fullRun();
  const [edgeId, stored] = [...run.graph.edges][0]!;
  const reversed = Object.fromEntries(Object.entries(stored).reverse()) as typeof stored;
  run.graph.edges.set(edgeId, reversed);
  assert.deepEqual(differences(run.graph, run.log), []);
});

plainTest('the change log keeps the reason of an entity change, and a log without one is still replayed', () => {
  const run = fullRun();
  const last = run.log.at(-1)!;
  assert.ok(last.op === 'entity.update');
  assert.equal(last.reason, 'it helps now');
  const { reason: _reason, ...old } = last;
  assert.deepEqual(differences(run.graph, [...run.log.slice(0, -1), old]), []);
});
