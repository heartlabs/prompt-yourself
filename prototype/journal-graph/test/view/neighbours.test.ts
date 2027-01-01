import assert from 'node:assert/strict';
import { startEntry } from '../../src/graph/apply.ts';
import { edgesBetween, neighboursOf, pageOf } from '../../src/view/neighbours.ts';
import type { Neighbour } from '../../src/view/neighbours.ts';
import { titleOf } from '../../src/view/search.ts';
import { compilation, edge, withEntities } from '../support/compilation.ts';
import { covers, plainTest, specTest } from '../support/spec-test.ts';
import { indexOf, sample } from '../support/view.ts';

const ALL = { hideEvents: false, showEnded: true };
const NO_EVENTS = { hideEvents: true, showEnded: true };
const names = (neighbours: Neighbour[]) => neighbours.map(({ node }) => titleOf(node));

specTest(
  'neighbours come by display state, then weight, then recency',
  [
    covers(
      'ui.md',
      'The center graph paginates the neighbours and orders them by their edges:',
      'by display state: durable, temporary, unmarked, expired, ended',
      'for the same display state, by weight, highest first',
      'for the same weight, by recency, newest first',
    ),
  ],
  () => {
    const states = neighboursOf(indexOf(sample()), 'ent_me', NO_EVENTS).right.filter(({ node }) => titleOf(node) !== 'Dog');
    assert.deepEqual(names(states), ['Durable', 'Temporary', 'Unmarked', 'Expired', 'Ended']);

    const run = compilation(['one', 'two']);
    withEntities(run, 'Old', 'Heavy', 'New');
    edge(run, 'Old', 'likes');
    edge(run, 'Heavy', 'likes', { event_ids: run.eventIds });
    startEntry(run, '2026-06-05', ['three']);
    edge(run, 'New', 'likes');
    assert.deepEqual(names(neighboursOf(indexOf(run), 'ent_me', NO_EVENTS).right), ['Heavy', 'New', 'Old']);
  },
);

specTest(
  'neighbours are paginated, and no page loses one',
  [covers('ui.md', 'The center graph paginates the neighbours and orders them by their edges:')],
  () => {
    const all = Array.from({ length: 32 }, (_, index) => index);
    const pages = [0, 1, 2].map((page) => pageOf(all, page, 15));
    assert.deepEqual(pages.flatMap(({ items }) => items), all);
    assert.deepEqual(pages.map(({ from, to, pages: count }) => [from, to, count]), [[1, 15, 3], [16, 30, 3], [31, 32, 3]]);
    assert.equal(pageOf(all.slice(0, 3), 2, 15).page, 0, 'a page that is gone becomes the last one');
  },
);

specTest(
  'the graph shows the direct neighbours only, one in both directions on both sides',
  [
    covers(
      'ui.md',
      'The center graph shows the selected node with its incoming and outgoing edges only.',
      'The center graph shows a neighbour connected in both directions on both sides.',
      'When several edges connect the selected node and one neighbour, the center graph collapses them into one connector per side, with a count badge.',
    ),
  ],
  () => {
    const run = sample();
    withEntities(run, 'Far away');
    edge(run, 'Far away', 'barks at', { from: 'Dog' });
    const { left, right } = neighboursOf(indexOf(run), 'ent_me', NO_EVENTS);
    assert.deepEqual(names(left), ['Dog']);
    assert.deepEqual(left[0]!.edges.map(({ caption }) => caption), ['protects']);
    const dogs = right.filter(({ node }) => titleOf(node) === 'Dog');
    assert.deepEqual(dogs.map(({ edges }) => edges.length), [2], 'one connector for both edges');
    assert.ok(!names(right).includes('Far away'));
  },
);

specTest(
  'the focused view holds all edges between the two nodes, in both directions',
  [covers('ui.md', 'When the human clicks the badge, the UI opens a focused view of those two nodes and all edges between them.')],
  () => {
    const between = edgesBetween(indexOf(sample()), 'ent_me', 'ent_dog', { showEnded: true });
    assert.deepEqual(between.map(({ caption }) => caption).sort(), ['feeds', 'protects', 'walks']);
  },
);

specTest(
  'hiding events hides neighbouring events only',
  [covers('ui.md', 'A topbar toggle, `hide events`, hides events in the left pane and neighbouring events in the center graph.')],
  () => {
    const index = indexOf(sample());
    const kinds = (id: string, filter: typeof ALL) => {
      const { left, right } = neighboursOf(index, id, filter);
      return new Set([...left, ...right].map(({ node }) => node.kind));
    };
    assert.deepEqual(kinds('ent_me', ALL), new Set(['entity', 'event']));
    assert.deepEqual(kinds('ent_me', NO_EVENTS), new Set(['entity']));
    assert.deepEqual(kinds('ev_2026-06-04_01', NO_EVENTS), new Set(['entity']), 'a selected event keeps its entities');
  },
);

plainTest('ended edges can be left out', () => {
  const { right } = neighboursOf(indexOf(sample()), 'ent_me', { hideEvents: true, showEnded: false });
  assert.ok(!names(right).includes('Ended'));
});
