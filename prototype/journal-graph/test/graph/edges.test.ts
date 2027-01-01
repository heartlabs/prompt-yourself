import assert from 'node:assert/strict';
import { startEntry } from '../../src/graph/apply.ts';
import { DISPLAY_STATES } from '../../src/graph/derive.ts';
import { covers, plainTest, specTest } from '../support/spec-test.ts';
import { compilation, edge, edgesOf, entity, eventEdges, onlyEdge, refusalsOf, send, withEntities } from '../support/compilation.ts';

specTest(
  'the graph is events, entities, edges between entities and edges from events',
  [
    covers(
      'journal-graph.md',
      'The **graph** consists of the events, the read model, and the edges that connect the two.',
      'The **read model** is every entity and every edge between entities, at a point in time.',
      'An **edge** connects two nodes.',
      'There are two kinds:',
    ),
  ],
  () => {
    const run = compilation(['I started pottery']);
    withEntities(run, 'Pottery');
    assert.deepEqual(edge(run, 'Pottery', 'invests in'), []);
    const { events, entities, edges, eventEdges: fromEvents } = run.graph;
    assert.deepEqual([events.size, entities.size, edges.size, fromEvents.size], [1, 2, 1, 2]);
    for (const { from, to } of edges.values()) assert.ok(entities.has(from) && entities.has(to));
    for (const { from, to } of fromEvents.values()) assert.ok(events.has(from) && entities.has(to));
  },
);

specTest(
  'an event gets an edge to every entity it created or updated, and to both entities of an edge',
  [
    covers(
      'journal-graph.md',
      'An edge from an event to an entity only says that the event touched the entity.',
      'The compiler writes this edge to every entity the event created or updated, and to both entities of every edge the event asserted or ended.',
    ),
  ],
  () => {
    const run = compilation(['met Aaron and Bea', 'Aaron again', 'they know each other', 'still', 'no more', 'nothing']);
    const [met, again, know, still, end] = run.eventIds as [string, string, string, string, string];
    withEntities(run, 'Aaron', 'Bea');
    assert.deepEqual(eventEdges(run), [`${met}->ent_aaron`, `${met}->ent_bea`]);

    send(run, { changed_entities: [{ id: 'ent_aaron', description: 'a friend', event_ids: [again] }] });
    assert.ok(eventEdges(run).includes(`${again}->ent_aaron`));

    for (const [event, change] of [
      [know, () => edge(run, 'Bea', 'knows', { from: 'Aaron', event_ids: [know] })],
      [still, () => edge(run, 'Bea', 'knows', { from: 'Aaron', event_ids: [still] })],
      [end, () => send(run, { end_edges: [{ id: onlyEdge(run).id, event_ids: [end] }] })],
    ] as const) {
      assert.deepEqual(change(), []);
      assert.deepEqual(eventEdges(run).filter((key) => key.startsWith(event)), [`${event}->ent_aaron`, `${event}->ent_bea`]);
    }
    assert.ok(!eventEdges(run).some((key) => key.startsWith(run.eventIds[5]!)), 'an event without a change touches nothing');
  },
);

specTest(
  'a refused change leaves no edge from its event',
  [covers('journal-graph.md', 'The compiler writes this edge to every entity the event created or updated')],
  () => {
    const run = compilation(['met Bo']);
    assert.deepEqual(send(run, { new_entities: [{ caption: 'Bo', description: '', event_ids: run.eventIds }] }), ['empty_description']);
    assert.deepEqual(eventEdges(run), []);
  },
);

specTest(
  'the compile agent writes edges between entities, and none from an event',
  [
    covers(
      'journal-graph.md',
      'An edge between two entities states one thing about them in its caption.',
      'The compile agent writes these edges.',
    ),
  ],
  () => {
    const run = compilation(['met Aaron']);
    withEntities(run, 'Aaron');
    assert.deepEqual(edge(run, 'Aaron', 'touches', { from: run.eventIds[0]! }), ['event_as_entity']);
    assert.deepEqual(edge(run, 'Aaron', 'likes'), []);
    assert.equal(onlyEdge(run).caption, 'likes');
  },
);

specTest(
  'an edge from an event is only its two ends, and cannot be ended or asserted',
  [
    covers(
      'journal-graph.md',
      'Of the two kinds, only an edge between two entities has a caption, a weight, a recency, an expectation or a display state.',
      'Only such an edge can end.',
      'A rule about an edge with any of these properties therefore means an edge between two entities.',
    ),
  ],
  () => {
    const run = compilation(['met Aaron']);
    withEntities(run, 'Aaron');
    const [[key, fromEvent]] = [...run.graph.eventEdges] as [[string, object]];
    assert.deepEqual(fromEvent, { from: run.eventIds[0], to: 'ent_aaron' });
    assert.deepEqual(edgesOf(run), [], 'nothing is derived for it');
    assert.deepEqual(send(run, { end_edges: [{ id: key, event_ids: run.eventIds }] }), ['unknown_edge_id']);
    assert.deepEqual(send(run, { revive_edges: [{ id: key, event_ids: run.eventIds }] }), ['unknown_edge_id']);
  },
);

specTest(
  'both directions and a bidirectional edge are three edges, each with its own weight',
  [
    covers(
      'journal-graph.md',
      '`A → B`, `B → A`, and `A ↔ B` are three different edges, even with the same caption, each with its own weight.',
    ),
  ],
  () => {
    const run = compilation(['one', 'two']);
    withEntities(run, 'A', 'B');
    assert.deepEqual(edge(run, 'B', 'loves', { from: 'A' }), []);
    assert.deepEqual(edge(run, 'A', 'loves', { from: 'B' }), []);
    assert.deepEqual(edge(run, 'B', 'loves', { from: 'A', bidirectional: true }), []);
    // A bidirectional edge is the same one from either side.
    assert.deepEqual(edge(run, 'A', 'loves', { from: 'B', bidirectional: true, event_ids: [run.eventIds[1]!] }), []);
    assert.deepEqual(
      edgesOf(run).map(({ from, to, bidirectional, weight }) => [from, to, bidirectional, weight]),
      [
        ['ent_a', 'ent_b', false, 1],
        ['ent_b', 'ent_a', false, 1],
        ['ent_a', 'ent_b', true, 2],
      ],
    );
  },
);

specTest(
  'the first assertion creates the edge; weight counts events, recency is the newest of them',
  [
    covers(
      'journal-graph.md',
      'An event **asserts** an edge when the event shows that the edge holds.',
      'The first assertion creates the edge.',
      '**Weight** — the number of events that have asserted the edge.',
      '**Recency** — the date of the newest of those events.',
    ),
  ],
  () => {
    const run = compilation(['I hate olives', 'I still hate olives']);
    withEntities(run, 'Olives');
    assert.deepEqual(edge(run, 'Olives', 'hates', { event_ids: run.eventIds }), []);
    assert.equal(onlyEdge(run).weight, 2, 'one per event, not one per change');
    assert.deepEqual(edge(run, 'Olives', 'hates', { event_ids: [run.eventIds[1]!] }), ['edge_unchanged'], 'an event counts once');

    startEntry(run, '2026-06-20', ['olives again', 'and I am over it']);
    assert.deepEqual(edge(run, 'Olives', 'hates'), []);
    assert.equal(onlyEdge(run).weight, 3);
    assert.equal(onlyEdge(run).recency, '2026-06-20');

    startEntry(run, '2026-06-21', ['over it']);
    assert.deepEqual(send(run, { end_edges: [{ id: onlyEdge(run).id, event_ids: run.eventIds }] }), []);
    assert.equal(onlyEdge(run).weight, 3, 'an ending asserts nothing');
    assert.equal(onlyEdge(run).recency, '2026-06-20');
  },
);

specTest(
  'an edge ends with its event and loses its expectation',
  [
    covers(
      'journal-graph.md',
      'An edge is either current or ended.',
      'An **ended** edge has the event that ended the edge, and no expectation.',
      'An edge holds from the event that makes it true until an event makes it false.',
    ),
  ],
  () => {
    const run = compilation(['I try pottery', 'I stopped']);
    withEntities(run, 'Pottery');
    edge(run, 'Pottery', 'tries', { expectation: 'durable' });
    assert.equal(onlyEdge(run).ended, undefined);
    const stopped = run.eventIds[1]!;
    assert.deepEqual(send(run, { end_edges: [{ id: onlyEdge(run).id, event_ids: [stopped] }] }), []);
    assert.deepEqual(onlyEdge(run).ended, { eventId: stopped, date: run.date });
    assert.equal(onlyEdge(run).expectation, undefined);
    assert.deepEqual(send(run, { end_edges: [{ id: onlyEdge(run).id, event_ids: [stopped] }] }), ['edge_already_ended']);
  },
);

specTest(
  'a revived edge is the same edge, current again, with its events and a new expectation',
  [
    covers(
      'journal-graph.md',
      'Asserting an ended edge **revives** the edge: the same edge is current again and keeps the events that asserted the edge before.',
      'When the compile agent creates or revives an edge, the compile agent decides the expectation anew.',
      'Without such a basis, the edge has no expectation.',
    ),
  ],
  () => {
    const run = compilation(['I try pottery', 'I stopped', 'I am back', 'stopped again', 'back for a month']);
    const [, stopped, back, stoppedAgain, month] = run.eventIds as [string, string, string, string, string];
    withEntities(run, 'Pottery');
    edge(run, 'Pottery', 'tries', { expectation: 'durable' });
    const { id } = onlyEdge(run);
    assert.deepEqual(send(run, { revive_edges: [{ id, event_ids: [back] }] }), ['edge_not_ended']);

    send(run, { end_edges: [{ id, event_ids: [stopped] }] });
    assert.deepEqual(send(run, { revive_edges: [{ id, event_ids: [back] }] }), []);
    const revived = onlyEdge(run);
    assert.equal(revived.id, id);
    assert.equal(revived.ended, undefined);
    assert.deepEqual(revived.assertedBy, [run.eventIds[0], back]);
    assert.equal(revived.expectation, undefined, 'the old expectation does not come back');

    send(run, { end_edges: [{ id, event_ids: [stoppedAgain] }] });
    assert.deepEqual(send(run, { revive_edges: [{ id, expectation: 'temporary', until: '2026-07-04', event_ids: [month] }] }), []);
    assert.deepEqual(onlyEdge(run).expectation, { kind: 'temporary', until: '2026-07-04' });
  },
);

specTest(
  'an edge without a stated expectation has none',
  [covers('journal-graph.md', 'Without such a basis, the edge has no expectation.')],
  () => {
    const run = compilation();
    withEntities(run, 'Olives');
    edge(run, 'Olives', 'hates');
    edge(run, 'Olives', 'cooks', { expectation: 'none' });
    assert.deepEqual(edgesOf(run).map(({ expectation }) => expectation), [undefined, undefined]);
  },
);

specTest(
  'a temporary expectation needs a date, and only a temporary one has it',
  [
    covers(
      'journal-graph.md',
      'A **current** edge may have an **expectation**, which says how long the edge is expected to hold:',
      '**durable** — lasting; a change would have been mentioned in the journal.',
      '**temporary** — expected to resolve by a date.',
      'The compile agent MUST give the date, either announced in the journal ("the bus starts on the 20th") or inferred.',
    ),
  ],
  () => {
    const run = compilation();
    withEntities(run, 'Pottery');
    const tries = (more: object) => edge(run, 'Pottery', 'tries', more);
    assert.deepEqual(tries({ expectation: 'temporary' }), ['temporary_without_until']);
    assert.deepEqual(tries({ expectation: 'temporary', until: 'next month' }), ['invalid_until']);
    assert.deepEqual(tries({ expectation: 'temporary', until: '2026-02-30' }), ['invalid_until']);
    assert.deepEqual(tries({ expectation: 'durable', until: '2026-07-01' }), ['until_without_temporary']);
    assert.deepEqual(tries({ until: '2026-07-01' }), ['until_without_temporary']);
    assert.deepEqual(edgesOf(run), []);
    assert.deepEqual(tries({ expectation: 'temporary', until: '2026-07-01' }), []);
    assert.deepEqual(onlyEdge(run).expectation, { kind: 'temporary', until: '2026-07-01' });
  },
);

specTest(
  'an assertion keeps, changes or removes the expectation',
  [covers('journal-graph.md', 'When an event asserts an expired edge, the compile agent SHOULD set the expectation anew.')],
  () => {
    const run = compilation(['one', 'two', 'three', 'four']);
    const [, two, three, four] = run.eventIds as [string, string, string, string];
    withEntities(run, 'Pottery');
    const tries = (more: object) => edge(run, 'Pottery', 'tries', more);
    tries({ expectation: 'temporary', until: '2026-06-01' });
    assert.equal(onlyEdge(run).displayState, 'expired');
    assert.deepEqual(tries({ event_ids: [two] }), []);
    assert.deepEqual(onlyEdge(run).expectation, { kind: 'temporary', until: '2026-06-01' }, 'left out: unchanged');
    assert.deepEqual(tries({ event_ids: [three], expectation: 'temporary', until: '2026-08-01' }), []);
    assert.equal(onlyEdge(run).displayState, 'temporary');
    assert.deepEqual(tries({ event_ids: [four], expectation: 'none' }), []);
    assert.equal(onlyEdge(run).expectation, undefined);
    // A new expectation is a change, also from an event that already counts.
    assert.deepEqual(tries({ event_ids: [four], expectation: 'durable' }), []);
    assert.equal(onlyEdge(run).weight, 4);
  },
);

specTest(
  'the display state follows from the edge and the newest event, never from today',
  [
    covers(
      'journal-graph.md',
      'The **display state** of an edge is derived from the edge, never set or stored:',
      '| current, durable | durable | probably still true |',
      '| current, temporary, date not passed | temporary | likely still true |',
      '| current, temporary, date passed | expired | probably not true (an opinion) |',
      '| current, no expectation | unmarked | go read the context |',
      '| ended | ended | not true (a fact) |',
      'The date has passed when it is earlier than the date of the newest event in the graph.',
      "Today's date plays no part.",
    ),
  ],
  () => {
    const run = compilation();
    withEntities(run, 'Bus');
    edge(run, 'Bus', 'trusts', { expectation: 'durable' });
    edge(run, 'Bus', 'waits for', { expectation: 'temporary', until: '2026-06-20' });
    edge(run, 'Bus', 'likes');
    edge(run, 'Bus', 'drives');
    const id = (caption: string) => edgesOf(run).find((item) => item.caption === caption)!.id;
    send(run, { end_edges: [{ id: id('drives'), event_ids: run.eventIds }] });
    const states = () => edgesOf(run).map((item) => item.displayState);

    assert.deepEqual(states(), ['durable', 'temporary', 'unmarked', 'ended'], 'long past for today, not for the journal');
    startEntry(run, '2026-06-20', ['the day itself']);
    assert.equal(states()[1], 'temporary', 'the date itself has not passed');
    startEntry(run, '2026-06-21', ['the day after']);
    assert.deepEqual(states(), ['durable', 'expired', 'unmarked', 'ended']);
    for (const stored of run.graph.edges.values()) assert.ok(!('displayState' in stored));
    assert.equal(DISPLAY_STATES.length, 5);
  },
);

specTest(
  'silence never ends an edge, however long it lasts',
  [covers('journal-graph.md', 'Silence never ends an edge.')],
  () => {
    const run = compilation();
    withEntities(run, 'Bus');
    edge(run, 'Bus', 'waits for', { expectation: 'temporary', until: '2026-06-20' });
    startEntry(run, '2036-01-01', ['ten years later']);
    assert.equal(onlyEdge(run).displayState, 'expired');
    assert.equal(onlyEdge(run).ended, undefined);
  },
);

specTest(
  'caption, entities and direction of an edge never change',
  [
    covers(
      'journal-graph.md',
      'The compile agent MUST NOT change the caption, entities or direction of an existing edge, not even to fix a typo.',
      'Changed meaning is a new edge.',
    ),
  ],
  () => {
    const run = compilation(['I haet olives', 'I love olives now']);
    const event_ids = [run.eventIds[1]!];
    withEntities(run, 'Olives', 'Capers');
    edge(run, 'Olives', 'haets');
    const { id } = onlyEdge(run);
    for (const more of [{ caption: 'hates' }, { to: 'Capers' }, { from: 'Olives', to: 'Me' }, { bidirectional: true }]) {
      assert.deepEqual(send(run, { asserted_edges: [{ id, event_ids, ...more }] }), ['unknown_key'], 'an assertion has no such key');
    }
    assert.deepEqual(send(run, { new_edges: [{ id, from: 'Me', to: 'Olives', caption: 'hates', event_ids } as never] }), ['unknown_key'], 'a new edge has no id');
    assert.deepEqual([onlyEdge(run).from, onlyEdge(run).to, onlyEdge(run).caption], ['ent_me', 'ent_olives', 'haets']);
    assert.equal(onlyEdge(run).weight, 1);

    assert.deepEqual(edge(run, 'Olives', 'loves', { event_ids }), []);
    assert.deepEqual(edgesOf(run).map(({ caption, weight }) => [caption, weight]), [['haets', 1], ['loves', 1]]);
  },
);

specTest(
  'the caption of an edge never repeats the caption of its entities, the author included',
  [
    covers('journal-graph.md', 'The compile agent MUST NOT repeat the caption of either entity in the caption of their edge.'),
    covers('journal-graph.md', 'The compile agent MAY name other entities in a caption as prose, without connecting them to the edge.'),
    covers('journal-graph.md', '*Example:* `Me --drives Ana to--> School`.'),
  ],
  () => {
    const run = compilation();
    withEntities(run, 'Pottery', 'Ana', 'School', 'AI');
    assert.deepEqual(edge(run, 'Pottery', 'goes to pottery'), ['caption_repeats_entity']);
    assert.deepEqual(edge(run, 'Pottery', 'tells me about', { from: 'Ana' }), [], 'the author is not one of the two');
    assert.deepEqual(edge(run, 'Me', 'tells me about', { from: 'Ana' }), ['caption_repeats_entity']);
    assert.deepEqual(edge(run, 'AI', 'works with AI on'), ['caption_repeats_entity']);
    assert.deepEqual(edge(run, 'AI', 'waits for'), [], 'whole words only');
    assert.deepEqual(edge(run, 'Ana', 'names'), [], 'whole words only');
    assert.deepEqual(edge(run, 'School', 'drives Ana to'), []);
    const touched = [...run.graph.edges.values()].at(-1)!;
    assert.deepEqual([touched.from, touched.to], ['ent_me', 'ent_school']);
  },
);

plainTest('an edge that exists can be asserted although a later caption of an entity repeats its words', () => {
  const run = compilation(['one', 'two']);
  withEntities(run, 'Clay class');
  edge(run, 'Clay class', 'learns pottery in');
  send(run, { changed_entities: [{ id: 'ent_clay-class', caption: 'Pottery', event_ids: run.eventIds }] });
  assert.deepEqual(edge(run, 'Pottery', 'learns pottery in', { event_ids: [run.eventIds[1]!] }), []);
});

plainTest('an edge is asserted by its id, or by a new edge that equals it', () => {
  const run = compilation(['one', 'two', 'three']);
  const [, two, three] = run.eventIds as [string, string, string];
  withEntities(run, 'Olives');
  edge(run, 'Olives', 'hates');
  const { id } = onlyEdge(run);
  assert.deepEqual(send(run, { asserted_edges: [{ id, expectation: 'durable', event_ids: [two] }] }), []);
  assert.deepEqual(edge(run, 'Olives', 'hates', { event_ids: [three] }), []);
  assert.deepEqual([onlyEdge(run).weight, onlyEdge(run).expectation], [3, { kind: 'durable' }]);
  assert.deepEqual(send(run, { asserted_edges: [{ id, event_ids: [two] }] }), ['edge_unchanged'], 'an event counts once');
});

plainTest('several edges between the same two entities coexist', () => {
  const run = compilation();
  withEntities(run, 'Ana');
  for (const more of [{ bidirectional: true }, {}, { from: 'Ana', to: 'Me' }]) {
    assert.deepEqual(edge(run, 'Ana', 'worries about', more), []);
  }
  assert.deepEqual(edge(run, 'Ana', 'plays chess with'), []);
  assert.equal(new Set(edgesOf(run).map(({ id }) => id)).size, 4);
});

plainTest('an edge needs two known, different entities, and creates none', () => {
  const run = compilation();
  withEntities(run, 'Olives');
  assert.deepEqual(edge(run, 'Olives', 'hates', { from: 'Aaron' }), ['unknown_entity']);
  assert.deepEqual(edge(run, '  ', 'hates'), ['unknown_entity']);
  assert.deepEqual(edge(run, 'Me', 'knows'), ['self_edge']);
  assert.equal(entity(run, 'Aaron'), undefined);
  assert.deepEqual(
    send(run, {
      new_entities: [{ caption: 'Aaron', description: 'a friend', event_ids: run.eventIds }],
      new_edges: [{ from: 'Aaron', to: 'Olives', caption: 'hates', event_ids: run.eventIds }],
    }),
    [],
    'an entity of the same answer counts',
  );
});

plainTest('captions of edges are words, not notation', () => {
  const run = compilation();
  withEntities(run, 'Coding agent');
  for (const caption of ['Me --starts--> Coding agent', 'likes (a lot)', 'a - b', 'a--b', 'likes: it', 'café ☕']) {
    const [refusal] = refusalsOf(run, { new_edges: [{ from: 'Me', to: 'Coding agent', caption, event_ids: run.eventIds }] });
    assert.equal(refusal!.code, 'invalid_caption', caption);
    assert.match(refusal!.instead, /between the dashes/);
  }
  assert.deepEqual(edge(run, 'Coding agent', "can't ask for help from"), []);
  assert.deepEqual(edge(run, 'Coding agent', 'plays table-tennis with'), []);
});
