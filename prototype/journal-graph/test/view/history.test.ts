import assert from 'node:assert/strict';
import { startEntry } from '../../src/graph/apply.ts';
import { causedBy, historyOf } from '../../src/view/history.ts';
import { compilation, edge, onlyEdge, send, withEntities } from '../support/compilation.ts';
import { covers, plainTest, specTest } from '../support/spec-test.ts';
import { indexOf } from '../support/view.ts';

/** An edge that is created, asserted twice, ended and revived. */
function run() {
  const target = compilation(['one', 'two', 'three']);
  const [, two, three] = target.eventIds as [string, string, string];
  withEntities(target, 'Pottery');
  edge(target, 'Pottery', 'tries', { expectation: 'temporary', until: '2026-07-01' });
  edge(target, 'Pottery', 'tries', { event_ids: [two] });
  edge(target, 'Pottery', 'tries', { event_ids: [three], expectation: 'durable' });
  startEntry(target, '2026-06-20', ['stop', 'back']);
  const { id } = onlyEdge(target);
  send(target, { end_edges: [{ id, reason: 'too expensive', event_ids: [target.eventIds[0]!] }] });
  send(target, { revive_edges: [{ id, event_ids: [target.eventIds[1]!] }] });
  return { target, id };
}

specTest(
  'the history of an edge shows its life and every expectation it had',
  [
    covers(
      'ui.md',
      'The history of an edge shows when the edge was created, asserted, ended and revived, and every expectation the edge has had.',
    ),
  ],
  () => {
    const { target, id } = run();
    assert.deepEqual(
      historyOf(indexOf(target), id).map(({ date, action, details, eventIds }) => [date, action, details, eventIds]).reverse(),
      [
        ['2026-06-04', 'created', ['temporary until 2026-07-01'], ['ev_2026-06-04_01']],
        ['2026-06-04', 'asserted', [], ['ev_2026-06-04_02']],
        ['2026-06-04', 'asserted', ['now durable'], ['ev_2026-06-04_03']],
        ['2026-06-20', 'ended', ['too expensive'], ['ev_2026-06-20_01']],
        ['2026-06-20', 'revived', ['no expectation'], ['ev_2026-06-20_02']],
      ],
    );
  },
);

specTest(
  'the history of an entity holds the history of its edges, on both ends',
  [covers('ui.md', 'For an entity, the details include its edges, its events and the history of its edges.')],
  () => {
    const { target } = run();
    const index = indexOf(target);
    const actions = (id: string) => historyOf(index, id).map(({ action }) => action);
    assert.deepEqual(actions('ent_me'), ['revived', 'ended', 'asserted', 'asserted', 'created']);
    assert.deepEqual(actions('ent_pottery'), [...actions('ent_me'), 'created']);
  },
);

plainTest('an event shows what it caused, and a new caption keeps the old one readable', () => {
  const { target } = run();
  const event_ids = [target.eventIds[1]!];
  send(target, { changed_entities: [{ id: 'ent_pottery', caption: 'Ceramics', description: 'it calms me', event_ids }] });
  const [changed, revived] = causedBy(indexOf(target), event_ids[0]!);
  assert.equal(changed!.subject, 'Pottery');
  assert.deepEqual(changed!.details, ['caption → "Ceramics"', 'description → "it calms me"']);
  assert.equal(revived!.action, 'revived');
});
