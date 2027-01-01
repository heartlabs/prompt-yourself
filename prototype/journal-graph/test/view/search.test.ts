import assert from 'node:assert/strict';
import { search, titleOf } from '../../src/view/search.ts';
import { compilation, withEntities } from '../support/compilation.ts';
import { covers, plainTest, specTest } from '../support/spec-test.ts';
import { indexOf, sample } from '../support/view.ts';

const found = (query: string, hideEvents = false) => search(indexOf(sample()), query, hideEvents).nodes.map(titleOf);

specTest(
  'the search finds captions, descriptions and the captions of edges',
  [covers('ui.md', 'The left pane offers a fulltext search over nodes, including the captions of their edges.')],
  () => {
    assert.deepEqual(found('durab'), ['Durable']);
    assert.deepEqual(found('what dog means'), ['Dog'], 'by description');
    assert.deepEqual(found('told in full'), ['2026-06-04'], 'by the description of an event');
    assert.deepEqual(found('protects').sort(), ['Dog', 'Me'], 'by the caption of an edge, at both ends');
    assert.deepEqual(found('nowhere'), []);
  },
);

specTest(
  'without a query the newest events are listed, or the pane says that events are hidden',
  [
    covers(
      'ui.md',
      'When there is no query, the left pane lists the newest events.',
      'If events are hidden, the left pane says so instead.',
      'A topbar toggle, `hide events`, hides events in the left pane and neighbouring events in the center graph.',
    ),
  ],
  () => {
    const index = indexOf(sample());
    const newest = search(index, ' ', false);
    assert.equal(newest.message, 'newest events');
    assert.deepEqual(newest.nodes.map(({ description }) => description), [
      'the newest event',
      'the second event',
      'the first event, told in full length',
    ]);
    assert.deepEqual(search(index, '', true), { nodes: [], total: 0, message: 'events are hidden' });
    assert.deepEqual(found('event', true), []);
  },
);

plainTest('its own words rank before the caption of an edge, and a cut list says so', () => {
  const run = compilation();
  withEntities(run, ...Array.from({ length: 70 }, (_, index) => `Widget ${index}`));
  const result = search(indexOf(run), 'widget', true);
  assert.equal(result.nodes.length, 60);
  assert.equal(result.message, '70 matches, the first 60 shown');
  assert.deepEqual(found('walks'), ['Dog', 'Me']);
});
