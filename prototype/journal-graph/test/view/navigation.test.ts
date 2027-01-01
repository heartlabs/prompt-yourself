import assert from 'node:assert/strict';
import { crumbLabel } from '../../src/view/labels.ts';
import { canGoBack, clear, jump, pick, placeFrom, selectedId, START, walk } from '../../src/view/navigation.ts';
import type { Place } from '../../src/view/navigation.ts';
import { covers, specTest } from '../support/spec-test.ts';
import { edgeId, indexOf, sample } from '../support/view.ts';

specTest(
  'the graph extends the path, the left pane resets it',
  [
    covers(
      'ui.md',
      'Breadcrumbs show the path taken.',
      'Graph navigation extends the path.',
      'Selecting a node in the left pane resets the path.',
      'When the human clicks a node in the left pane, the UI selects the node.',
    ),
  ],
  () => {
    const walked = walk(walk(pick(START, 'a'), 'b'), 'c');
    assert.deepEqual(walked.trail, ['a', 'b', 'c']);
    assert.equal(selectedId(walked), 'c');
    assert.deepEqual(jump(walked, 0).trail, ['a']);
    assert.deepEqual(pick(walked, 'd').trail, ['d']);
    assert.equal(selectedId(clear(walked)), null);
  },
);

specTest(
  'one can go back as often as there were steps, also after a pick in the left pane',
  [covers('ui.md', "The browser's back button and the in-app back button walk the navigation history.")],
  () => {
    // The browser keeps every place, and gives it back as plain data.
    const history: Place[] = [START];
    const go = (step: (place: Place) => Place) => history.push(structuredClone(step(history.at(-1)!)));
    assert.equal(canGoBack(history.at(-1)!), false);
    go((place) => pick(place, 'a'));
    go((place) => walk(place, 'b'));
    go((place) => pick(place, 'c'));
    go(clear);
    const seen: (string | null)[] = [];
    while (canGoBack(placeFrom(history.at(-1)))) {
      history.pop();
      seen.push(selectedId(placeFrom(history.at(-1))));
    }
    assert.deepEqual(seen, ['c', 'b', 'a', null]);
    assert.deepEqual(placeFrom(null), START, 'an entry the app did not make');
  },
);

specTest(
  'a breadcrumb names an entity by its caption and an event by its id',
  [covers('ui.md', 'an event in the breadcrumbs, shown as "Event" plus its id')],
  () => {
    const run = sample();
    const index = indexOf(run);
    assert.equal(crumbLabel(index, 'ent_dog'), 'Dog');
    assert.equal(crumbLabel(index, 'ev_2026-06-04_01'), 'Event ev_2026-06-04_01');
    assert.equal(crumbLabel(index, edgeId(run, 'walks')), 'Me → walks → Dog');
  },
);
