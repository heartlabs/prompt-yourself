import assert from 'node:assert/strict';
import { startEntry } from '../../src/graph/apply.ts';
import { covers, plainTest, specTest } from '../support/spec-test.ts';
import { compilation, entity, JUNE_4, refusalsOf, send, withEntities } from '../support/compilation.ts';

specTest(
  'an event has a date and a description, and an id that counts within its date',
  [
    covers('journal-graph.md', '**Event** — what happened, with a date and a short description.'),
    covers('journal-graph.md', 'A **node** is an event or an entity.'),
  ],
  () => {
    const run = compilation(['one', 'two']);
    startEntry(run, '2026-06-05', ['three']);
    assert.deepEqual([...run.graph.events.values()], [
      { id: 'ev_2026-06-04_01', date: JUNE_4, description: 'one' },
      { id: 'ev_2026-06-04_02', date: JUNE_4, description: 'two' },
      { id: 'ev_2026-06-05_01', date: '2026-06-05', description: 'three' },
    ]);
  },
);

specTest(
  'an event cannot be created twice, and no change alters one',
  [covers('journal-graph.md', 'An event is immutable and created once.')],
  () => {
    const run = compilation(['one']);
    const before = structuredClone([...run.graph.events.values()]);
    withEntities(run, 'Aaron');
    assert.deepEqual(send(run, { changed_entities: [{ id: run.eventIds[0]!, caption: 'Other', description: 'x', event_ids: run.eventIds }] }), [
      'unknown_entity_id',
    ]);
    assert.deepEqual([...run.graph.events.values()], before);
    assert.throws(() => startEntry(run, JUNE_4, ['another']), /a second time/);
  },
);

specTest(
  'anything can be an entity, with a caption and a description',
  [
    covers(
      'journal-graph.md',
      '**Entity** — a person, mood, object, place, concept, fantasy, anything.',
      'An entity has a **caption**, which names the entity, and a short description.',
    ),
  ],
  () => {
    const run = compilation();
    for (const caption of ['Aaron', 'Dread', 'Bicycle', 'Pool', 'Honesty', 'Dragon of my dreams']) {
      const description = `what ${caption} means to me`;
      assert.deepEqual(send(run, { new_entities: [{ caption, description, event_ids: run.eventIds }] }), []);
      assert.equal(entity(run, caption)!.description, description);
    }
  },
);

specTest(
  'captions with different parentheses are different entities',
  [
    covers(
      'journal-graph.md',
      "An entity's caption uses parentheses for disambiguation.",
      '*Example:* `Birds (Movie)` vs `Birds (Animal)`.',
    ),
  ],
  () => {
    const run = compilation();
    withEntities(run, 'Birds (Movie)', 'Birds (Animal)');
    assert.equal(entity(run, 'Birds (Movie)')!.id, 'ent_birds-movie');
    assert.equal(entity(run, 'Birds (Animal)')!.id, 'ent_birds-animal');
  },
);

specTest(
  'the author exists from the start, and a second one is refused',
  [
    covers(
      'journal-graph.md',
      '**Author** — the person who wrote the journal, the first-person "I".',
      'There is always exactly one entity for the author.',
    ),
  ],
  () => {
    const run = compilation();
    assert.equal(run.graph.entities.size, 1);
    assert.equal(entity(run, 'Me')!.id, 'ent_me');

    const author = { description: 'the writer', event_ids: run.eventIds };
    assert.deepEqual(send(run, { new_entities: [{ caption: 'I', ...author }] }), ['second_author']);
    withEntities(run, 'Aaron');
    assert.deepEqual(send(run, { changed_entities: [{ id: 'ent_aaron', caption: 'I', event_ids: run.eventIds }] }), ['second_author']);
    // A change to the one author is no second author.
    assert.deepEqual(send(run, { changed_entities: [{ id: 'ent_me', ...author }] }), []);
    assert.equal(entity(run, 'Me')!.description, 'the writer');
    // Not even under a new caption does the author leave room for another one.
    assert.deepEqual(send(run, { changed_entities: [{ id: 'ent_me', caption: 'Tom', event_ids: run.eventIds }] }), []);
    assert.deepEqual(send(run, { new_entities: [{ caption: 'Me', ...author }] }), ['second_author']);
  },
);

plainTest('an entity is found by its normalised caption and keeps its spelling', () => {
  const run = compilation();
  withEntities(run, 'Garden Shed', 'Würfelspiel');
  assert.deepEqual(send(run, { new_entities: [{ caption: ' garden-shed ', description: 'my tools', event_ids: run.eventIds }] }), ['caption_conflict']);
  assert.equal(run.graph.entities.size, 3);
  assert.equal(entity(run, 'GARDEN  Shed')!.caption, 'Garden Shed');
  assert.ok(entity(run, 'garden_shed'));
  assert.equal(entity(run, 'wuerfelspiel'), undefined, 'no transliteration');
});

plainTest('a new caption needs the id of the entity and must be free', () => {
  const run = compilation();
  withEntities(run, 'Aaron', 'Bea');
  assert.deepEqual(send(run, { changed_entities: [{ id: 'ent_aaron', caption: 'Bea', event_ids: run.eventIds }] }), ['caption_conflict']);
  assert.deepEqual(send(run, { changed_entities: [{ id: 'ent_bea', caption: 'Bea (work)', event_ids: run.eventIds }] }), []);
  assert.equal(run.graph.entities.get('ent_bea')!.caption, 'Bea (work)');
});

plainTest('a description is needed for a new entity and may be left out for a known one', () => {
  const run = compilation();
  const event_ids = run.eventIds;
  assert.deepEqual(send(run, { new_entities: [{ caption: 'X', description: '', event_ids }] }), ['empty_description']);
  assert.deepEqual(send(run, { new_entities: [{ caption: 'X', event_ids }] }), ['empty_description']);
  assert.deepEqual(send(run, { new_entities: [{ caption: 'X', description: 'kept', event_ids }] }), []);
  assert.deepEqual(send(run, { changed_entities: [{ id: 'ent_x', description: '', event_ids }] }), ['empty_description']);
  assert.deepEqual(send(run, { changed_entities: [{ id: 'ent_x', event_ids }] }), ['entity_unchanged']);
  assert.deepEqual(send(run, { changed_entities: [{ id: 'ent_x', caption: 'X', description: 'kept', event_ids }] }), ['entity_unchanged']);
});

plainTest('a second change to the same entity in one answer is refused', () => {
  const run = compilation();
  const event_ids = run.eventIds;
  assert.deepEqual(
    send(run, {
      new_entities: [
        { caption: 'Ana', description: 'my neighbour', event_ids },
        { caption: 'ana', description: 'also my neighbour', event_ids },
      ],
    }),
    ['double_target'],
  );
  assert.equal(entity(run, 'Ana')!.description, 'my neighbour');
});

plainTest('captions of entities are words, not notation', () => {
  const run = compilation();
  for (const caption of ['Birds (Movie', 'A (B) (C)', 'Me, the author', 'Birds ()', 'café ☕', "'"]) {
    assert.deepEqual(send(run, { new_entities: [{ caption, description: 'x', event_ids: run.eventIds }] }), ['invalid_caption'], caption);
  }
  withEntities(run, 'Birds (Movie)', 'Super Productivity (SP)', 'Bücherregal', 'Self-reflection');
});

plainTest('an unknown entity id is refused with similar entities', () => {
  const run = compilation();
  withEntities(run, 'Pottery class');
  const [refusal] = refusalsOf(run, {
    changed_entities: [{ id: 'ent_pottery', description: 'x', event_ids: run.eventIds }],
  });
  assert.equal(refusal!.code, 'unknown_entity_id');
  assert.match(refusal!.instead, /ent_pottery-class "Pottery class"/);
});

plainTest('a new entity has no id, and an existing one is not created again', () => {
  const run = compilation();
  withEntities(run, 'Pottery');
  const event_ids = run.eventIds;
  const withId = { id: 'ent_choir', caption: 'Choir', description: 'x', event_ids };
  assert.deepEqual(send(run, { new_entities: [withId] }), ['unknown_key']);

  const [refusal] = refusalsOf(run, { new_entities: [{ caption: 'pottery', description: 'my calm', event_ids }] });
  assert.equal(refusal!.code, 'caption_conflict');
  assert.match(refusal!.rule, /ent_pottery "Pottery"/);
  assert.match(refusal!.instead, /edges by its id ent_pottery, and list it under "changed_entities" only if its meaning changed/);
  assert.equal(entity(run, 'Pottery')!.description, 'what Pottery means to me');
});

plainTest('a changed entity must exist, and the refusal points to the list for new ones', () => {
  const run = compilation();
  const [refusal] = refusalsOf(run, { changed_entities: [{ id: 'ent_choir', description: 'x', event_ids: run.eventIds }] });
  assert.equal(refusal!.code, 'unknown_entity_id');
  assert.match(refusal!.instead, /under "new_entities"/);
});
