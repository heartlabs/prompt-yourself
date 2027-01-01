import assert from 'node:assert/strict';
import { covers, plainTest, specTest } from '../support/spec-test.ts';
import { compilation, edge, edgesOf, entity, onlyEdge, refusalsOf, send, withEntities } from '../support/compilation.ts';

specTest(
  'inconsistent changes are refused and change nothing',
  [
    covers(
      'compilation.md',
      'The compiler refuses inconsistent changes.',
      '*Example:* an unknown id, an empty caption, or changes that contradict each other.',
      'The compiler refuses every change that breaks a `MUST` or a `MUST NOT` on the compile agent.',
    ),
  ],
  () => {
    const run = compilation(['one', 'two']);
    withEntities(run, 'Olives');
    edge(run, 'Olives', 'hates');
    const { id } = onlyEdge(run);
    const changes = run.log.length;
    const event_ids = [run.eventIds[1]!];

    assert.deepEqual(send(run, { changed_entities: [{ id: 'ent_nope', caption: 'Nope', description: 'x', event_ids }] }), ['unknown_entity_id']);
    assert.deepEqual(send(run, { end_edges: [{ id: 'edg_nope', event_ids }] }), ['unknown_edge_id']);
    assert.deepEqual(send(run, { revive_edges: [{ id: 'edg_nope', event_ids }] }), ['unknown_edge_id']);
    assert.deepEqual(send(run, { asserted_edges: [{ id: 'edg_nope', event_ids }] }), ['unknown_edge_id']);
    assert.deepEqual(send(run, { new_entities: [{ caption: ' ', description: 'x', event_ids }] }), ['empty_caption']);
    assert.deepEqual(edge(run, 'Olives', ' '), ['empty_caption']);
    assert.deepEqual(
      send(run, {
        asserted_edges: [{ id, event_ids }],
        end_edges: [{ id, event_ids }],
      }),
      ['end_assert_conflict', 'end_assert_conflict'],
      'both are refused',
    );
    assert.equal(run.log.length, changes);
  },
);

specTest(
  'every change names events of this entry',
  [covers('compilation.md', 'For every change, the compile agent MUST name the event(s) that caused the change.')],
  () => {
    const run = compilation(['one']);
    withEntities(run, 'Olives');
    edge(run, 'Olives', 'hates');
    const { id } = onlyEdge(run);
    for (const event_ids of [undefined, [], [' '], ['ev_1999-01-01_01'], [run.eventIds[0]!, 'ev_1999-01-01_01']]) {
      assert.deepEqual(
        send(run, {
          new_entities: [{ caption: 'X', description: 'x', event_ids }],
          changed_entities: [{ id: 'ent_olives', description: 'x', event_ids }],
          new_edges: [{ from: 'Me', to: 'Olives', caption: 'cooks', event_ids }],
          asserted_edges: [{ id, event_ids }],
          end_edges: [{ id, event_ids }],
          revive_edges: [{ id, event_ids }],
        }),
        Array(6).fill('missing_event_ids'),
      );
    }
    const [refusal] = refusalsOf(run, { end_edges: [{ id }] });
    assert.match(refusal!.instead, /ev_2026-06-04_01: one/, 'the refusal lists the events');
  },
);

specTest(
  'an ended edge comes back by its id only',
  [
    covers(
      'compilation.md',
      'To revive an ended edge, the compile agent MUST name the edge by id.',
      'The compiler refuses a new edge that has the same entities, direction and caption as an ended edge.',
    ),
  ],
  () => {
    const run = compilation(['I hate olives', 'no more', 'again']);
    const again = [run.eventIds[2]!];
    withEntities(run, 'Olives');
    edge(run, 'Olives', 'hates');
    const { id } = onlyEdge(run);
    send(run, { end_edges: [{ id, event_ids: [run.eventIds[1]!] }] });

    for (const change of [
      { new_edges: [{ from: 'Me', to: 'Olives', caption: 'hates', event_ids: again }] },
      { asserted_edges: [{ id, event_ids: again }] },
    ]) {
      const [refusal] = refusalsOf(run, change);
      assert.equal(refusal!.code, 'ended_edge');
      assert.match(refusal!.rule, new RegExp(`${id}.*ended ${run.date}`), 'which edge, and when it ended');
      assert.match(refusal!.instead, new RegExp(`${id} in "revive_edges"`));
    }
    assert.ok(onlyEdge(run).ended);
    assert.deepEqual(send(run, { revive_edges: [{ id, event_ids: again }] }), []);
    assert.equal(onlyEdge(run).ended, undefined);
  },
);

specTest(
  'an unknown key is refused, wherever it is',
  [covers('compilation.md', 'The compiler coerces, guesses or silently drops nothing.')],
  () => {
    const run = compilation();
    withEntities(run, 'Olives');
    const event_ids = run.eventIds;
    const refusals = refusalsOf(run, {
      new_entities: [{ caption: 'X', descripton: 'typo', event_ids } as never],
      new_edges: [{ from: 'Me', to: 'Olives', caption: 'hates', expiry: '2026-07-01', event_ids } as never],
      retire_edges: [{ id: 'edg_x' }],
    });
    assert.deepEqual(refusals.map(({ where, code }) => [where, code]), [
      ['answer', 'unknown_key'],
      ['new_entities', 'unknown_key'],
      ['new_edges', 'unknown_key'],
    ]);
    assert.match(refusals[0]!.rule, /Unknown: retire_edges/);
    assert.match(refusals[2]!.rule, /Unknown: expiry/);
    assert.deepEqual(edgesOf(run), []);
  },
);

specTest(
  'a refusal names the change, the rule and what to do instead',
  [covers('compilation.md', 'A refusal names the refused change, the rule the change broke and what to do instead.')],
  () => {
    const run = compilation();
    withEntities(run, 'Pottery');
    const change = { from: 'Me', to: 'Pottery', caption: 'goes to Pottery', event_ids: run.eventIds };
    const [refusal] = refusalsOf(run, { new_edges: [change] });
    assert.deepEqual(refusal!.change, change);
    assert.match(refusal!.rule, /never repeats the caption/);
    assert.match(refusal!.instead, /remove the word "Pottery" from the caption/);
    assert.deepEqual([refusal!.where, refusal!.index, refusal!.date, refusal!.round], ['new_edges', 0, run.date, 0]);
  },
);

specTest(
  'a refused change is not applied in part, and accepted ones stay',
  [covers('compilation.md', 'Accepted changes stay applied.')],
  () => {
    const run = compilation();
    const event_ids = run.eventIds;
    assert.deepEqual(
      send(run, {
        new_entities: [
          { caption: 'Aaron', description: 'friend', event_ids },
          { caption: 'Ghost', description: '', event_ids },
        ],
        new_edges: [
          { from: 'Me', to: 'Ghost', caption: 'sees', event_ids },
          { from: 'Me', to: 'Aaron', caption: 'sees', event_ids },
        ],
      }),
      ['empty_description', 'unknown_entity'],
    );
    assert.ok(entity(run, 'Aaron'));
    assert.equal(entity(run, 'Ghost'), undefined);
    assert.equal(onlyEdge(run).to, 'ent_aaron');
  },
);

plainTest('a second change to the same edge in one answer is refused, the first one counts', () => {
  const run = compilation(['one', 'two']);
  withEntities(run, 'Olives');
  const change = { from: 'Me', to: 'Olives', caption: 'hates' };
  assert.deepEqual(
    refusalsOf(run, { new_edges: [{ ...change, event_ids: [run.eventIds[0]!] }, { ...change, event_ids: [run.eventIds[1]!] }] })
      .map(({ index, code }) => [index, code]),
    [[1, 'double_target']],
  );
  assert.equal(onlyEdge(run).weight, 1);
});

plainTest('a refused change does not take the target from a valid one', () => {
  const run = compilation(['one', 'two']);
  withEntities(run, 'Aaron', 'Bea');
  edge(run, 'Bea', 'plays chess with');
  const { id } = onlyEdge(run);
  const event_ids = [run.eventIds[1]!];
  assert.deepEqual(
    send(run, {
      changed_entities: [
        { id: 'ent_aaron', caption: 'Bea', event_ids },
        { id: 'ent_aaron', caption: 'Aaron', description: 'closer friend now', event_ids },
      ],
      asserted_edges: [
        { id, expectation: 'temporary', event_ids },
        { id, event_ids },
      ],
    }),
    ['caption_conflict', 'temporary_without_until'],
  );
  assert.equal(entity(run, 'Aaron')!.description, 'closer friend now');
  assert.equal(onlyEdge(run).weight, 2);
});
