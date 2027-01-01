import assert from 'node:assert/strict';
import type { CompileReport } from '../../src/compile/report.ts';
import { formatMetrics, measure } from '../../src/eval/metrics.ts';
import { plainTest } from '../support/spec-test.ts';
import { sample } from '../support/view.ts';

plainTest('the measures of a compiled graph', () => {
  const { graph, log } = sample();
  const report = {
    entries: [{ further_rounds: 2 }, { further_rounds: 0 }],
    refusals: [{ code: 'self_edge' }, { code: 'self_edge' }],
    llm: { calls: 5, cached: 0, promptTokens: 10, completionTokens: 3 },
    duration_ms: 1500,
  } as unknown as CompileReport;
  const metrics = measure('out', { graph, log, report } as Parameters<typeof measure>[1]);

  assert.deepEqual(metrics.counts, { events: 3, entities: 7, current_edges: 7, ended_edges: 1, event_edges: graph.eventEdges.size });
  assert.deepEqual(metrics.weights, { mean: 1, max: 1, share_w1: 1 });
  assert.deepEqual(metrics.display_states, { durable: 1, temporary: 1, unmarked: 4, expired: 1, ended: 1 });
  assert.deepEqual(metrics.created_with, { durable: 1, temporary: 2, none: 5 });
  assert.deepEqual(metrics.further_rounds, { total: 2, max: 2, entries: 1 });
  assert.deepEqual(metrics.events_with_edge, { count: 2, share: 0.667 });
  assert.deepEqual(metrics.refusals, { self_edge: 2 });
  assert.match(formatMetrics(metrics), /display states +durable 1, temporary 1, unmarked 4, expired 1, ended 1\ncreated with +durable 1, temporary 2, none 5/);
  assert.match(formatMetrics(metrics, metrics), /current edges +7 +\(baseline 7\)/);
});
