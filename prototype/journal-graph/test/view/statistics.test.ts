import assert from 'node:assert/strict';
import {
  coOccurring,
  endedEdges,
  EXPIRED_EDGES,
  mentionedAndConnected,
  queryEdges,
  revivals,
  severalEdges,
  stateCounts,
  totals,
} from '../../src/view/statistics.ts';
import { compilation, edge, send, withEntities } from '../support/compilation.ts';
import { covers, plainTest, specTest } from '../support/spec-test.ts';
import { edgeId, indexOf, sample } from '../support/view.ts';

specTest(
  'entities connected by several edges are found in any direction',
  [
    covers('ui.md', 'The statistics page aggregates the graph to find patterns:', 'entities connected by several edges'),
  ],
  () => {
    const [pair, ...others] = severalEdges(indexOf(sample()));
    assert.deepEqual(new Set([pair!.a, pair!.b]), new Set(['ent_me', 'ent_dog']));
    assert.equal(pair!.edges.length, 3);
    assert.deepEqual(others, []);
  },
);

specTest(
  'entities that events touch together without an edge are found',
  [covers('ui.md', 'entities that co-occur without being connected')],
  () => {
    const run = compilation(['one', 'two', 'three']);
    withEntities(run, 'Rain', 'Mist', 'Coffee');
    for (const caption of ['Rain', 'Mist', 'Coffee']) {
      for (const event of run.eventIds.slice(1)) {
        send(run, { changed_entities: [{ id: `ent_${caption.toLowerCase()}`, description: `${caption} ${event}`, event_ids: [event] }] });
      }
    }
    edge(run, 'Coffee', 'helps against', { from: 'Rain' });
    const pairs = coOccurring(indexOf(run)).map(({ a, b, events }) => [a, b, events]);
    assert.deepEqual(pairs, [
      ['ent_mist', 'ent_rain', 3],
      ['ent_coffee', 'ent_mist', 3],
    ]);
  },
);

specTest('events and edges of an entity are compared', [covers('ui.md', 'most mentioned vs most connected')], () => {
  const run = compilation(['one', 'two', 'three']);
  withEntities(run, 'Rain', 'Dog');
  send(run, { changed_entities: [{ id: 'ent_rain', description: 'wet', event_ids: run.eventIds }] });
  edge(run, 'Dog', 'walks');
  assert.deepEqual(
    mentionedAndConnected(indexOf(run)).map(({ entity, events, edges }) => [entity.caption, events, edges]),
    [['Rain', 3, 0], ['Me', 1, 1], ['Dog', 1, 1]],
  );
});

specTest('ended edges and revivals are listed, a revival with the ending it undid', [covers('ui.md', 'ended and revived edges')], () => {
  const run = sample();
  const id = edgeId(run, 'lives in');
  assert.deepEqual(endedEdges(indexOf(run)).map((item) => item.id), [id]);
  send(run, { revive_edges: [{ id, event_ids: run.eventIds }] });
  const index = indexOf(run);
  assert.deepEqual(endedEdges(index), []);
  assert.deepEqual(
    revivals(index).map((row) => [row.edge.id, row.ended, row.revived]),
    [[id, { date: '2026-06-04', eventIds: ['ev_2026-06-04_02'] }, { date: '2026-06-20', eventIds: ['ev_2026-06-20_01'] }]],
  );
});

specTest('the display states are counted', [covers('ui.md', 'how the display states are distributed')], () => {
  assert.deepEqual(stateCounts(indexOf(sample())).map(({ state, count, share }) => [state, count, share]), [
    ['durable', 1, '13%'],
    ['temporary', 1, '13%'],
    ['unmarked', 4, '50%'],
    ['expired', 1, '13%'],
    ['ended', 1, '13%'],
  ]);
});

specTest(
  'expired edges can be filtered by text and ordered by date, weight and recency',
  [covers('ui.md', 'The UI lets the human filter and order expired edges.')],
  () => {
    const run = compilation(['one', 'two'], '2026-06-04');
    withEntities(run, 'Bus', 'Letter', 'Guest');
    const until = (date: string) => ({ expectation: 'temporary' as const, until: date });
    edge(run, 'Bus', 'waits for', until('2026-05-03'));
    edge(run, 'Letter', 'waits for', { ...until('2026-05-01'), event_ids: run.eventIds });
    edge(run, 'Guest', 'hosts', until('2026-05-02'));
    edge(run, 'Guest', 'likes');
    const index = indexOf(run);
    const targets = (query: Partial<typeof EXPIRED_EDGES>) => queryEdges(index, { ...EXPIRED_EDGES, ...query }).map(({ to }) => to);
    assert.deepEqual(targets({}), ['ent_bus', 'ent_guest', 'ent_letter'], 'by date, the latest first');
    assert.equal(targets({ order: 'weight' })[0], 'ent_letter');
    assert.deepEqual(targets({ text: 'WAITS' }), ['ent_bus', 'ent_letter']);
    assert.deepEqual(targets({ text: 'guest' }), ['ent_guest']);
    assert.equal(targets({ state: 'all' }).length, 4);
    assert.deepEqual(targets({ state: 'ended' }), []);
    assert.deepEqual(queryEdges(indexOf(sample()), { state: 'all', text: 'walks', order: 'recency' }).length, 1);
  },
);

plainTest('the totals count current edges, ended edges and events without an entity', () => {
  assert.deepEqual(totals(indexOf(sample())).slice(0, 5), [
    ['events', 3],
    ['entities', 7],
    ['current edges', 7],
    ['ended edges', 1],
    ['events that touch no entity', 1],
  ]);
});
