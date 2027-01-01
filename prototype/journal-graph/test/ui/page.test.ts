import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { startEntry } from '../../src/graph/apply.ts';
import { DISPLAY_STATES } from '../../src/graph/derive.ts';
import { STATE_GLYPH } from '../../src/view/labels.ts';
import { compilation, edge, send } from '../support/compilation.ts';
import { openPage } from '../support/page.ts';
import { covers, plainTest, specTest } from '../support/spec-test.ts';
import { payloadOf, sample } from '../support/view.ts';

const open = () => openPage(payloadOf(sample()));

/** Opens the page and selects a node in the left pane. */
function openAt(query: string) {
  const page = open();
  page.change('input.search-input', { value: query });
  page.click('button.result');
  return page;
}

specTest(
  'the page has three panes, and the right one shows the selected node',
  [
    covers(
      'ui.md',
      'The UI has a left pane, a center graph and a right pane.',
      'The right pane shows the details of the selected node.',
      'When the human clicks a node in the left pane, the UI selects the node.',
    ),
  ],
  () => {
    const page = open();
    for (const pane of ['left', 'center', 'right']) assert.match(page.html(), new RegExp(`class="panel ${pane}"`));
    page.change('input.search-input', { value: 'durable' });
    page.click('button.result');
    assert.match(page.text('right'), /entity ent_durable Durable what Durable means to me/);
    assert.match(page.text('center'), /is born in/);
  },
);

specTest(
  'events are hidden at first, in the left pane and the graph, and the right pane shows them anyway',
  [
    covers(
      'ui.md',
      'When the UI opens, the toggle is on.',
      'A topbar toggle, `hide events`, hides events in the left pane and neighbouring events in the center graph.',
      'If events are hidden, the left pane says so instead.',
      'The right pane always shows events.',
    ),
  ],
  () => {
    const page = open();
    assert.equal(page.find('input')[0]!.props.checked, true);
    assert.match(page.text('left'), /hidden/);
    assert.equal(page.count('span.result-title', 'event'), 0);
    page.change('input.search-input', { value: 'durable' });
    page.click('button.result');
    assert.ok(!page.text('center').includes('the first event'));
    assert.match(page.text('right'), /the first event, told in full length/);

    page.change('input', { checked: false });
    assert.match(page.text('center'), /the first event, told in full/);
    page.change('input.search-input', { value: '' });
    assert.match(page.text('left'), /the newest event/);
  },
);

specTest(
  'a click on the count badge opens the two nodes with all edges between them',
  [
    covers(
      'ui.md',
      'When the human clicks the badge, the UI opens a focused view of those two nodes and all edges between them.',
      'When several edges connect the selected node and one neighbour, the center graph collapses them into one connector per side, with a count badge.',
      'the count badge in the center graph',
      'Each exception is one click from the full text.',
    ),
  ],
  () => {
    const page = openAt('what durable means');
    page.click('g.node', 'Me');
    assert.equal(page.count('g.edge-badge', '×2'), 1);
    assert.ok(!page.text('center').includes('walks'));
    page.click('g.edge-badge');
    for (const caption of ['walks', 'feeds', 'protects']) assert.equal(page.count('text.card-caption', caption), 1, caption);
    assert.ok(!page.text('center').includes('is born in'), 'only the two nodes');
    page.click('button.focus-back');
    assert.match(page.text('center'), /is born in/);
  },
);

specTest(
  'the back buttons of the browser and the app walk the same history, the breadcrumbs the path',
  [
    covers(
      'ui.md',
      "The browser's back button and the in-app back button walk the navigation history.",
      'Breadcrumbs show the path taken.',
      'Graph navigation extends the path.',
      'Selecting a node in the left pane resets the path.',
    ),
  ],
  () => {
    const page = openAt('what durable means');
    const crumbs = () => page.find('span.crumb').length;
    page.click('g.node', 'Me');
    page.click('g.node', 'Temporary');
    assert.equal(crumbs(), 3);
    page.click('button.back');
    assert.match(page.text('right'), /entity ent_me Me/);
    page.outside(() => page.browser.history.back());
    assert.match(page.text('right'), /entity ent_durable/);
    assert.equal(crumbs(), 1);
    page.click('g.node', 'Me');
    page.change('input.search-input', { value: 'what dog means' });
    page.click('button.result');
    assert.equal(crumbs(), 1, 'the left pane starts a new path');
    page.click('button.back');
    assert.equal(crumbs(), 2, 'and one can go back to the old one');
  },
);

const LONG = Array.from({ length: 60 }, (_, index) => `word${index}`).join(' ');

/** An author with one long event, one long entity and one long edge. */
function long() {
  const run = compilation([`event ${LONG}`]);
  const event_ids = [run.eventIds[0]!];
  send(run, { new_entities: [{ caption: `Caption ${LONG}`, description: `description ${LONG}`, event_ids }] });
  edge(run, `Caption ${LONG}`, `edge ${LONG}`);
  return openPage(payloadOf(run));
}

specTest(
  'captions and descriptions are shown in full, and a click leads from a cut event to all of it',
  [
    covers(
      'ui.md',
      'The UI always shows captions and descriptions in full, with three exceptions:',
      'the event rows in the right pane',
      'an event in the breadcrumbs, shown as "Event" plus its id',
      'Each exception is one click from the full text.',
    ),
  ],
  () => {
    const page = long();
    page.change('input', { checked: false });
    page.change('input.search-input', { value: 'caption' });
    for (const start of ['Caption', 'description']) assert.ok(page.text('left').includes(`${start} ${LONG}`), start);
    page.click('button.result');
    for (const start of ['Caption', 'event', 'edge']) assert.ok(page.text('center').includes(`${start} ${LONG}`), start);
    for (const start of ['Caption', 'description', 'edge']) assert.ok(page.text('right').includes(`${start} ${LONG}`), start);

    page.click('button.event-row');
    assert.ok(page.text('right').includes(`event ${LONG}`));
    assert.equal(page.count('button.current', 'Event ev_2026-06-04_01'), 1);
    page.click('button.current');
    assert.ok(page.text('center').includes(`event ${LONG}`));

    // The markup holds the whole text, so only a style could cut it.
    const css = readFileSync(join(import.meta.dirname, '../../ui/styles.css'), 'utf8').replace(/\/\*.*?\*\//gs, '');
    const cutting = css.split('}').filter((rule) => /line-clamp|ellipsis/.test(rule)).map((rule) => rule.split('{')[0]!.trim());
    assert.deepEqual(cutting, ['.event-snippet']);
  },
);

specTest(
  'the display state of every edge is shown, in the graph, the lists, the details and the statistics',
  [covers('ui.md', 'The UI shows the display state of every edge.', 'The UI lets the human filter and order expired edges.')],
  () => {
    const states = { ended: 'lives in', expired: 'waits for', unmarked: 'likes', temporary: 'is expected to visit', durable: 'is born in' };
    const page = openAt('what durable means');
    page.click('g.node', 'Me');
    for (const state of DISPLAY_STATES) {
      const caption = states[state];
      assert.equal(page.count(`g.state-${state}`, `${STATE_GLYPH[state]} ${caption}`), 1, `graph: ${state}`);
      assert.equal(page.count(`span.state-${state}`, caption), 1, `list: ${state}`);
    }
    page.click('g.state-expired');
    assert.match(page.text('right'), /○ expired 2026-06-10 Probably not true/);
    assert.match(page.text('center'), /→ waits for ○ expired 2026-06-10/);

    page.click('button', 'statistics');
    assert.equal(page.count('option'), DISPLAY_STATES.length + 1 + 3);
    assert.match(page.text(), /1 edges edge display state weight recency Me → waits for → Expired ○ expired 2026-06-10/);
    page.change('select', { value: 'all' });
    assert.match(page.text(), /8 edges edge display state/);
  },
);

specTest(
  'the right pane shows edges, events and the whole history of an entity',
  [
    covers(
      'ui.md',
      'For an entity, the details include its edges, its events and the history of its edges.',
      'The history of an edge shows when the edge was created, asserted, ended and revived, and every expectation the edge has had.',
    ),
  ],
  () => {
    const text = openAt('what ended means').text('right');
    assert.match(text, /edges \(1\)/);
    assert.match(text, /events \(2\)/);
    assert.match(text, /2026-06-04 ended Me → lives in → Ended I moved/);
    assert.match(text, /2026-06-04 created Me → lives in → Ended no expectation/);
  },
);

plainTest('the event that ended an edge can be opened from the edge', () => {
  const page = openAt('what ended means');
  page.click('g.state-ended');
  page.click('button.event-row', 'the second event');
  assert.match(page.text('right'), /event ev_2026-06-04_02/);
});

plainTest('ended edges can be left out', () => {
  const page = openAt('what ended means');
  assert.match(page.text('center'), /lives in/);
  page.find('input')[1]!.props.onChange({ target: { checked: false } });
  page.outside(() => {});
  assert.ok(!page.text('center').includes('lives in'));
});

plainTest('a side with many neighbours has pages', () => {
  const run = compilation();
  startEntry(run, '2026-06-05', ['a full day']);
  for (let index = 0; index < 17; index++) {
    send(run, { new_entities: [{ caption: `Thing ${index}`, description: 'a thing', event_ids: run.eventIds }] });
    edge(run, `Thing ${index}`, 'owns');
  }
  const page = openPage(payloadOf(run));
  page.change('input.search-input', { value: 'author' });
  page.click('button.result');
  assert.equal(page.count('g.node'), 16);
  assert.match(page.text('center'), /1–15 of 17 · page 1\/2/);
  page.click('button', '›');
  assert.equal(page.count('g.node'), 3);
});
