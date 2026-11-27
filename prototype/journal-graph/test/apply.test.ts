import test from 'node:test';
import assert from 'node:assert/strict';
import { GraphStore } from '../src/compile/graph.ts';
import type { EdgeNode } from '../src/compile/graph.ts';
import {
  applyEvents,
  applyMutations,
  deriveBuildsEdges,
  seedAuthor,
} from '../src/compile/apply.ts';
import type { ApplyContext, ApplyResult, ChangelogEntry } from '../src/compile/apply.ts';
import type { Mutations } from '../src/compile/model.ts';

function context(date = '2026-06-04'): ApplyContext {
  return {
    store: new GraphStore(),
    changelog: [] as ChangelogEntry[],
    date,
    round: 0,
    dayEventIds: [],
    touched: new Map(),
    now: () => '2026-01-01T00:00:00.000Z',
  };
}

/** Extract a day's events and make them the only legal event_ids. */
function day(ctx: ApplyContext, descriptions: string[]) {
  const events = applyEvents(ctx, descriptions);
  ctx.dayEventIds = events.map((event) => event.id);
  return events;
}

function mutations(partial: Partial<Mutations>): Mutations {
  return { entities: [], edges: [], retire_edges: [], ...partial };
}

/** Agent-authored relationships only; compiler `builds` edges are excluded. */
function relations(ctx: ApplyContext): EdgeNode[] {
  return [...ctx.store.edges.values()].filter((edge) => edge.caption !== 'builds');
}

function builds(ctx: ApplyContext): EdgeNode[] {
  return [...ctx.store.edges.values()].filter((edge) => edge.caption === 'builds');
}

function codes(result: ApplyResult): string[] {
  return result.refusals.map((refusal) => refusal.code);
}

function seedMe(ctx: ApplyContext): void {
  seedAuthor(ctx);
}

test('events get sequential per-date ids and global sequence numbers', () => {
  const ctx = context('2026-06-04');
  const events = day(ctx, ['one', 'two']);
  assert.deepEqual(events.map((event) => event.id), ['ev_2026-06-04_01', 'ev_2026-06-04_02']);
  assert.deepEqual(events.map((event) => event.seq), [1, 2]);

  const nextDay = applyEvents({ ...ctx, date: '2026-06-05' }, ['three']);
  assert.equal(nextDay[0]!.id, 'ev_2026-06-05_01');
  assert.equal(nextDay[0]!.seq, 3);
  assert.equal(ctx.changelog.filter((entry) => entry.op === 'event.create').length, 3);
});

test('entity update matches by normalized caption and keeps the catalog spelling', () => {
  const ctx = context();
  const events = day(ctx, ['met aaron']);
  applyMutations(
    ctx,
    mutations({
      entities: [{ caption: 'Aaron', description: 'Guy I met at work', event_ids: [events[0]!.id] }],
    }),
  );
  const result = applyMutations(
    ctx,
    mutations({
      entities: [{ caption: '  aaron ', description: 'Good friend', event_ids: [events[0]!.id] }],
    }),
  );

  assert.deepEqual(codes(result), []);
  assert.equal(ctx.store.entities.size, 1);
  const entity = [...ctx.store.entities.values()][0]!;
  assert.equal(entity.caption, 'Aaron', 'no cosmetic caption rewrite');
  assert.equal(entity.description, 'Good friend');
  assert.deepEqual(
    ctx.changelog.filter((entry) => entry.target.id === entity.id).map((entry) => entry.op),
    ['entity.create', 'entity.update_description'],
  );
});

test('renaming an entity requires its id and refuses a caption already in use', () => {
  const ctx = context();
  const [event] = day(ctx, ['met aaron and bea']);
  applyMutations(
    ctx,
    mutations({
      entities: [
        { caption: 'Aaron', description: 'friend', event_ids: [event!.id] },
        { caption: 'Bea', description: 'colleague', event_ids: [event!.id] },
      ],
    }),
  );
  const aaron = ctx.store.findEntityByCaption('Aaron')!;
  const bea = ctx.store.findEntityByCaption('Bea')!;

  const clash = applyMutations(
    ctx,
    mutations({ entities: [{ id: aaron.id, caption: 'Bea', event_ids: [event!.id] }] }),
  );
  assert.deepEqual(codes(clash), ['caption_conflict']);
  assert.equal(ctx.store.entities.get(aaron.id)!.caption, 'Aaron');

  const renamed = applyMutations(
    ctx,
    mutations({ entities: [{ id: bea.id, caption: 'Bea (work)', event_ids: [event!.id] }] }),
  );
  assert.deepEqual(codes(renamed), []);
  assert.equal(ctx.store.entities.get(bea.id)!.caption, 'Bea (work)');
});

test('parenthesised captions stay distinct', () => {
  const ctx = context();
  const [event] = day(ctx, ['birds']);
  applyMutations(
    ctx,
    mutations({
      entities: [
        { caption: 'Birds (Movie)', description: 'a movie', event_ids: [event!.id] },
        { caption: 'Birds (Animal)', description: 'an animal', event_ids: [event!.id] },
      ],
    }),
  );
  assert.deepEqual([...ctx.store.entities.values()].map((entity) => entity.id), [
    'ent_birds-movie',
    'ent_birds-animal',
  ]);
});

test('edge endpoints resolve by caption only when the entity exists in the catalog', () => {
  const ctx = context();
  seedMe(ctx);
  const [event] = day(ctx, ['aaron hates olives']);
  applyMutations(
    ctx,
    mutations({
      entities: [{ caption: 'Olives', description: 'food', event_ids: [event!.id] }],
    }),
  );

  const unknown = applyMutations(
    ctx,
    mutations({
      edges: [
        {
          from: 'Aaron',
          to: 'Olives',
          caption: 'hates',
          bidirectional: false,
          event_ids: [event!.id],
        },
      ],
    }),
  );
  assert.deepEqual(codes(unknown), ['unknown_entity_reference']);
  assert.equal(relations(ctx).length, 0);
  assert.equal(ctx.store.findEntityByCaption('Aaron'), undefined, 'no implicit entity');

  const created = applyMutations(
    ctx,
    mutations({
      entities: [{ caption: 'Aaron', description: 'friend', event_ids: [event!.id] }],
      edges: [
        { from: 'Aaron', to: 'Olives', caption: 'hates', bidirectional: false, event_ids: [event!.id] },
      ],
    }),
  );
  assert.deepEqual(codes(created), []);
  assert.equal(relations(ctx).length, 1);
});

test('direction and mutuality are separate edges; identity cannot change in place', () => {
  const ctx = context();
  seedMe(ctx);
  const [event] = day(ctx, ['a and b']);
  applyMutations(
    ctx,
    mutations({
      entities: [
        { caption: 'A', description: 'a', event_ids: [event!.id] },
        { caption: 'B', description: 'b', event_ids: [event!.id] },
      ],
      edges: [
        { from: 'A', to: 'B', caption: 'loves', bidirectional: false, event_ids: [event!.id] },
        { from: 'B', to: 'A', caption: 'loves', bidirectional: false, event_ids: [event!.id] },
        { from: 'A', to: 'B', caption: 'loves', bidirectional: true, event_ids: [event!.id] },
      ],
    }),
  );
  assert.equal(relations(ctx).length, 3);
  const directional = relations(ctx).find(
    (edge) => edge.from === 'ent_a' && edge.to === 'ent_b' && !edge.bidirectional,
  )!;

  const flipped = applyMutations(
    ctx,
    mutations({
      edges: [
        { id: directional.id, from: 'B', to: 'A', caption: 'loves', bidirectional: false, event_ids: [event!.id] },
      ],
    }),
  );
  assert.deepEqual(codes(flipped), ['identity_change']);
  assert.equal(relations(ctx).length, 3);

  const mutual = applyMutations(
    ctx,
    mutations({
      edges: [
        { id: directional.id, from: 'A', to: 'B', caption: 'loves', bidirectional: true, event_ids: [event!.id] },
      ],
    }),
  );
  assert.deepEqual(codes(mutual), ['identity_change']);
});

test('an event is never an edge endpoint', () => {
  const ctx = context();
  seedMe(ctx);
  const [event] = day(ctx, ['I met Aaron']);
  applyMutations(
    ctx,
    mutations({ entities: [{ caption: 'Aaron', description: 'A friend', event_ids: [event!.id] }] }),
  );
  const result = applyMutations(
    ctx,
    mutations({
      edges: [
        { from: event!.id, to: 'Aaron', caption: 'builds', bidirectional: false, event_ids: [event!.id] },
      ],
    }),
  );
  assert.deepEqual(codes(result), ['event_endpoint_not_allowed']);
  assert.equal([...ctx.store.edges.values()].filter((edge) => edge.from.startsWith('ev_')).length, 0);
});

test('missing, foreign or malformed event ids are refused', () => {
  const ctx = context();
  const [event] = day(ctx, ['hello']);

  const none = applyMutations(ctx, mutations({ entities: [{ caption: 'X', description: 'x' }] }));
  assert.deepEqual(codes(none), ['missing_event_ids']);

  const foreign = applyMutations(
    ctx,
    mutations({
      entities: [{ caption: 'X', description: 'x', event_ids: ['ev_1999-01-01_01'] }],
    }),
  );
  assert.deepEqual(codes(foreign), ['missing_event_ids']);

  const ok = applyMutations(
    ctx,
    mutations({ entities: [{ caption: 'X', description: 'x', event_ids: [event!.id] }] }),
  );
  assert.deepEqual(codes(ok), []);
});

test('empty caption and description are refusals, absent description is unchanged', () => {
  const ctx = context();
  const [event] = day(ctx, ['something']);

  const emptyCaption = applyMutations(
    ctx,
    mutations({ entities: [{ caption: '   ', description: 'x', event_ids: [event!.id] }] }),
  );
  assert.deepEqual(codes(emptyCaption), ['empty_caption']);

  const emptyDescription = applyMutations(
    ctx,
    mutations({ entities: [{ caption: 'X', description: '', event_ids: [event!.id] }] }),
  );
  assert.deepEqual(codes(emptyDescription), ['empty_description']);

  const missingDescription = applyMutations(
    ctx,
    mutations({ entities: [{ caption: 'X', event_ids: [event!.id] }] }),
  );
  assert.deepEqual(codes(missingDescription), ['empty_description'], 'a new entity needs a definition');

  applyMutations(
    ctx,
    mutations({ entities: [{ caption: 'X', description: 'kept', event_ids: [event!.id] }] }),
  );
  const unchanged = applyMutations(
    ctx,
    mutations({ entities: [{ caption: 'X', event_ids: [event!.id] }] }),
  );
  assert.deepEqual(codes(unchanged), ['entity_unchanged']);
});

test('an unchanged entity re-statement is refused, not silently accepted', () => {
  const ctx = context();
  const [event] = day(ctx, ['I worry about Marina']);
  applyMutations(
    ctx,
    mutations({ entities: [{ caption: 'Marina', description: 'my wife', event_ids: [event!.id] }] }),
  );
  const result = applyMutations(
    ctx,
    mutations({ entities: [{ caption: 'Marina', event_ids: [event!.id] }] }),
  );
  assert.deepEqual(codes(result), ['entity_unchanged']);
  assert.match(result.refusals[0]!.message, /ent_marina/);
});

test('two mutations for the same target in one batch are refused', () => {
  const ctx = context();
  const [event] = day(ctx, ['Marina']);
  const result = applyMutations(
    ctx,
    mutations({
      entities: [
        { caption: 'Marina', description: 'my wife', event_ids: [event!.id] },
        { caption: 'marina', description: 'also my wife', event_ids: [event!.id] },
      ],
    }),
  );
  assert.deepEqual(codes(result), ['batch_conflict']);
  assert.equal(ctx.store.findEntityByCaption('Marina')!.description, 'my wife');
});

test('a self edge is refused', () => {
  const ctx = context();
  seedMe(ctx);
  const [event] = day(ctx, ['me']);
  const result = applyMutations(
    ctx,
    mutations({
      edges: [{ from: 'Me', to: 'Me', caption: 'knows', bidirectional: false, event_ids: [event!.id] }],
    }),
  );
  assert.deepEqual(codes(result), ['self_edge']);
});

test('weight and recency follow create, reinforce, retire, revive', () => {
  const ctx = context();
  seedMe(ctx);
  const [e1, e2] = day(ctx, ['I hate olives', 'I still hate olives']);

  const created = applyMutations(
    ctx,
    mutations({
      entities: [
        { caption: 'Olives', description: 'food', event_ids: [e1!.id, e2!.id] },
      ],
      edges: [{ from: 'Me', to: 'Olives', caption: 'hates', bidirectional: false, event_ids: [e1!.id] }],
    }),
  );
  assert.deepEqual(codes(created), []);
  const edge = relations(ctx)[0]!;
  assert.equal(edge.weight, 1);
  assert.equal(edge.last_event_id, e1!.id);

  // Same event twice inside one mutation counts once.
  const reinforced = applyMutations(
    ctx,
    mutations({
      edges: [{ from: 'Me', to: 'Olives', caption: 'hates', bidirectional: false, event_ids: [e2!.id, e2!.id] }],
    }),
  );
  assert.deepEqual(codes(reinforced), []);
  assert.equal(edge.weight, 2);
  assert.equal(edge.last_event_id, e2!.id);
  assert.equal(ctx.changelog.filter((entry) => entry.op === 'edge.reinforce').length, 1);

  const again = applyMutations(
    ctx,
    mutations({
      edges: [{ from: 'Me', to: 'Olives', caption: 'hates', bidirectional: false, event_ids: [e2!.id] }],
    }),
  );
  assert.deepEqual(codes(again), ['edge_unchanged'], 'the same event cannot count twice for one edge');

  const retired = applyMutations(
    ctx,
    mutations({ retire_edges: [{ id: edge.id, reason: 'taste changed', event_ids: [e2!.id] }] }),
  );
  assert.deepEqual(codes(retired), []);
  assert.equal(edge.retired, true);
  assert.equal(edge.weight, 2, 'the retire event already counted today');
  assert.equal(edge.retired_by, e2!.id);
  assert.equal(ctx.changelog.filter((entry) => entry.op === 'edge.retire').length, 1);

  const revive = applyMutations(
    ctx,
    mutations({
      edges: [{ id: edge.id, from: 'Me', to: 'Olives', caption: 'hates', bidirectional: false, event_ids: [e2!.id] }],
    }),
  );
  assert.deepEqual(codes(revive), []);
  assert.equal(edge.retired, false);
  assert.equal(edge.weight, 2, 'weight counts distinct events, not mutations');

  const secondRetire = applyMutations(
    ctx,
    mutations({ retire_edges: [{ id: edge.id, event_ids: [e2!.id] }] }),
  );
  assert.deepEqual(codes(secondRetire), []);
  const twice = applyMutations(
    ctx,
    mutations({ retire_edges: [{ id: edge.id, event_ids: [e2!.id] }] }),
  );
  assert.deepEqual(codes(twice), ['edge_already_retired']);
});

test('reviving with a new caption writes revive and update_caption', () => {
  const ctx = context();
  seedMe(ctx);
  const [e1, e2] = day(ctx, ['I hate olives', 'I love olives now']);
  applyMutations(
    ctx,
    mutations({
      entities: [{ caption: 'Olives', description: 'food', event_ids: [e1!.id] }],
      edges: [{ from: 'Me', to: 'Olives', caption: 'hates', bidirectional: false, event_ids: [e1!.id] }],
    }),
  );
  const edge = relations(ctx)[0]!;
  applyMutations(
    ctx,
    mutations({ retire_edges: [{ id: edge.id, reason: 'changed my mind', event_ids: [e1!.id] }] }),
  );
  const result = applyMutations(
    ctx,
    mutations({
      edges: [{ id: edge.id, from: 'Me', to: 'Olives', caption: 'loves', bidirectional: false, event_ids: [e2!.id] }],
    }),
  );
  assert.deepEqual(codes(result), []);
  assert.deepEqual(result.outcomes.map((outcome) => outcome.code), ['edge_revived']);
  assert.deepEqual(
    ctx.changelog.slice(-2).map((entry) => entry.op),
    ['edge.revive', 'edge.update_caption'],
  );
  assert.equal(edge.caption, 'loves');
  assert.equal(edge.weight, 2, 'one touch per (edge, event) per day');
});

test('retire and re-assert of the same edge in one batch refuse both', () => {
  const ctx = context();
  seedMe(ctx);
  const [e1, e2] = day(ctx, ['I hate olives', 'I still hate olives']);
  applyMutations(
    ctx,
    mutations({
      entities: [{ caption: 'Olives', description: 'food', event_ids: [e1!.id] }],
      edges: [{ from: 'Me', to: 'Olives', caption: 'hates', bidirectional: false, event_ids: [e1!.id] }],
    }),
  );
  const edge = relations(ctx)[0]!;
  const weight = edge.weight;

  const result = applyMutations(
    ctx,
    mutations({
      edges: [{ id: edge.id, from: 'Me', to: 'Olives', caption: 'hates', bidirectional: false, event_ids: [e2!.id] }],
      retire_edges: [{ id: edge.id, event_ids: [e2!.id] }],
    }),
  );
  assert.deepEqual(result.refusals.map((refusal) => `${refusal.where}:${refusal.code}`).sort(), [
    'edge:retire_assert_conflict',
    'retire_edge:retire_assert_conflict',
  ]);
  assert.equal(edge.retired, false, 'neither mutation is applied');
  assert.equal(edge.weight, weight);
});

test('retiring by id refuses unknown ids and compiler-owned builds edges', () => {
  const ctx = context();
  seedMe(ctx);
  const [event] = day(ctx, ['I met Aaron']);
  const start = ctx.changelog.length;
  applyMutations(
    ctx,
    mutations({ entities: [{ caption: 'Aaron', description: 'friend', event_ids: [event!.id] }] }),
  );
  deriveBuildsEdges(ctx, start);
  const buildEdge = builds(ctx)[0]!;
  assert.ok(buildEdge);

  const unknown = applyMutations(
    ctx,
    mutations({ retire_edges: [{ id: 'edg_nope', event_ids: [event!.id] }] }),
  );
  assert.deepEqual(codes(unknown), ['unknown_edge_id']);

  const owned = applyMutations(
    ctx,
    mutations({ retire_edges: [{ id: buildEdge.id, event_ids: [event!.id] }] }),
  );
  assert.deepEqual(codes(owned), ['compiler_owned_edge']);
  assert.equal(buildEdge.retired, false);
});

test('renaming a relationship onto an existing caption is refused', () => {
  const ctx = context();
  seedMe(ctx);
  const [event] = day(ctx, ['Marina and me']);
  applyMutations(
    ctx,
    mutations({
      entities: [{ caption: 'Marina', description: 'my wife', event_ids: [event!.id] }],
      edges: [
        { from: 'Me', to: 'Marina', caption: 'worries about', bidirectional: false, event_ids: [event!.id] },
        { from: 'Me', to: 'Marina', caption: 'plays chess with', bidirectional: false, event_ids: [event!.id] },
      ],
    }),
  );
  const [, chess] = relations(ctx);
  const result = applyMutations(
    ctx,
    mutations({
      edges: [
        { id: chess!.id, from: 'Me', to: 'Marina', caption: 'worries about', bidirectional: false, event_ids: [event!.id] },
      ],
    }),
  );
  assert.deepEqual(codes(result), ['caption_conflict']);
  assert.equal(chess!.caption, 'plays chess with');
});

test('several relationships between the same pair coexist', () => {
  const ctx = context();
  seedMe(ctx);
  const [event] = day(ctx, ['Marina and me']);
  const result = applyMutations(
    ctx,
    mutations({
      entities: [{ caption: 'Marina', description: 'my wife', event_ids: [event!.id] }],
      edges: [
        { from: 'Me', to: 'Marina', caption: 'is married to', bidirectional: true, event_ids: [event!.id] },
        { from: 'Me', to: 'Marina', caption: 'worries about', bidirectional: false, event_ids: [event!.id] },
        { from: 'Marina', to: 'Me', caption: 'finds tense today', bidirectional: false, event_ids: [event!.id] },
      ],
    }),
  );
  assert.deepEqual(codes(result), []);
  assert.equal(relations(ctx).length, 3);
});

test('a refused mutation is not partially applied; accepted ones stay applied', () => {
  const ctx = context();
  seedMe(ctx);
  const [event] = day(ctx, ['I met Aaron']);
  const result = applyMutations(
    ctx,
    mutations({
      entities: [
        { caption: 'Aaron', description: 'friend', event_ids: [event!.id] },
        { caption: 'Ghost', description: '', event_ids: [event!.id] },
      ],
      edges: [
        { from: 'Me', to: 'Ghost', caption: 'sees', bidirectional: false, event_ids: [event!.id] },
        { from: 'Me', to: 'nobody', caption: 'sees', bidirectional: false, event_ids: [event!.id] },
      ],
    }),
  );
  assert.deepEqual(codes(result).sort(), [
    'empty_description',
    'unknown_entity_reference',
    'unknown_entity_reference',
  ]);
  assert.ok(ctx.store.findEntityByCaption('Aaron'));
  assert.equal(ctx.store.findEntityByCaption('Ghost'), undefined);
  assert.equal(relations(ctx).length, 0);
});

test('builds edges are derived only from applied mutations', () => {
  const ctx = context();
  seedMe(ctx);
  const events = day(ctx, ['I played table tennis with Aaron', 'I met Bo']);
  const [first, second] = events;
  const start = ctx.changelog.length;

  applyMutations(
    ctx,
    mutations({
      entities: [{ caption: 'Aaron', description: 'A friend from work', event_ids: [first!.id] }],
      edges: [
        { from: 'Me', to: 'Aaron', caption: 'plays table tennis with', bidirectional: false, event_ids: [first!.id] },
      ],
    }),
  );
  // Refused mutation: no builds edge may come from it.
  applyMutations(
    ctx,
    mutations({ entities: [{ caption: 'Bo', description: '', event_ids: [second!.id] }] }),
  );

  const created = deriveBuildsEdges(ctx, start);
  assert.equal(created, 2);
  const derived = builds(ctx).map((edge) => `${edge.from}->${edge.to}`).sort();
  assert.deepEqual(derived, [`${first!.id}->ent_aaron`, `${first!.id}->ent_me`]);
  for (const edge of builds(ctx)) {
    assert.equal(edge.weight, 1);
    assert.equal(edge.last_event_id, edge.from);
    assert.equal(edge.retired, false);
  }

  // Re-deriving must not duplicate or re-weight anything.
  assert.equal(deriveBuildsEdges(ctx, start), 0);
  assert.equal(builds(ctx).length, 2);

  // Every builds edge is justified by a changelog entry naming that event.
  const changelog = ctx.changelog.slice(start);
  for (const edge of builds(ctx)) {
    const justified = changelog.some(
      (entry) => entry.event_ids.includes(edge.from) && entry.target.kind !== 'event',
    );
    assert.ok(justified, `${edge.id} has no changelog entry`);
  }

  // No agent-authored edge leaves an event.
  for (const edge of ctx.store.edges.values()) {
    if (edge.from.startsWith('ev_')) assert.equal(edge.caption, 'builds');
  }
});

test('graph round-trips through jsonl', () => {
  const ctx = context();
  const [event] = day(ctx, ['hello']);
  applyMutations(
    ctx,
    mutations({ entities: [{ caption: 'X', description: 'x', event_ids: [event!.id] }] }),
  );
  const parsed = GraphStore.fromJSONL(ctx.store.toJSONL());
  assert.equal(parsed.events.size, 1);
  assert.equal(parsed.entities.size, 1);
  assert.equal(parsed.nextSeq, 2);
});

test('old graph files default edge weight to 1', () => {
  const line = JSON.stringify({
    type: 'edge',
    id: 'edg_a--b',
    from: 'ent_a',
    to: 'ent_b',
    caption: 'knows',
    bidirectional: false,
    retired: false,
  });
  const parsed = GraphStore.fromJSONL(`${line}\n`);
  assert.equal([...parsed.edges.values()][0]!.weight, 1);
});

test('author entity is seeded once', () => {
  const ctx = context();
  const first = seedAuthor(ctx);
  const second = seedAuthor(ctx);
  assert.equal(first.id, 'ent_me');
  assert.equal(second.id, 'ent_me');
  assert.equal(ctx.store.entities.size, 1);
});

test('caption matching folds separators but keeps parenthetical disambiguation', () => {
  const ctx = context();
  const [event] = day(ctx, ['energy']);
  applyMutations(
    ctx,
    mutations({
      entities: [
        { caption: 'Energy Management', description: 'my energy budget', event_ids: [event!.id] },
        { caption: 'Birds (Movie)', description: 'a film', event_ids: [event!.id] },
      ],
    }),
  );
  applyMutations(
    ctx,
    mutations({
      entities: [
        { caption: 'energy-management', description: 'same thing', event_ids: [event!.id] },
        { caption: 'Birds (Animal)', description: 'a bird', event_ids: [event!.id] },
      ],
    }),
  );

  assert.equal(ctx.store.entities.size, 3);
  assert.equal(ctx.store.findEntityByCaption('ENERGY  Management')!.description, 'same thing');
  assert.ok(ctx.store.findEntityByCaption('Birds (Movie)'));
  assert.ok(ctx.store.findEntityByCaption('Birds (Animal)'));

  // No transliteration: Müllplatz is not muellplatz.
  applyMutations(
    ctx,
    mutations({ entities: [{ caption: 'Müllplatz', description: 'tip', event_ids: [event!.id] }] }),
  );
  assert.equal(ctx.store.findEntityByCaption('muellplatz'), undefined);
});

test('repair rounds are visible in the changelog', () => {
  const ctx = context();
  const [event] = day(ctx, ['hello']);
  ctx.round = 2;
  applyMutations(
    ctx,
    mutations({ entities: [{ caption: 'X', description: 'x', event_ids: [event!.id] }] }),
  );
  assert.equal(ctx.changelog.at(-1)!.round, 2);
  ctx.round = 0;
});

test('a refused mutation does not consume its target in the batch', () => {
  const ctx = context();
  seedMe(ctx);
  const [event, later] = day(ctx, ['Marina and me, chess', 'Marina again']);
  applyMutations(
    ctx,
    mutations({
      entities: [
        { caption: 'Aaron', description: 'friend', event_ids: [event!.id] },
        { caption: 'Bea', description: 'colleague', event_ids: [event!.id] },
        { caption: 'Marina', description: 'my wife', event_ids: [event!.id] },
      ],
      edges: [
        { from: 'Me', to: 'Marina', caption: 'worries about', bidirectional: false, event_ids: [event!.id] },
        { from: 'Me', to: 'Marina', caption: 'plays chess with', bidirectional: false, event_ids: [event!.id] },
      ],
    }),
  );
  const aaron = ctx.store.findEntityByCaption('Aaron')!;
  const chess = relations(ctx).find((edge) => edge.caption === 'plays chess with')!;

  const result = applyMutations(
    ctx,
    mutations({
      entities: [
        { id: aaron.id, caption: 'Bea', event_ids: [later!.id] },
        { id: aaron.id, caption: 'Aaron', description: 'closer friend now', event_ids: [later!.id] },
      ],
      edges: [
        { id: chess.id, from: 'Me', to: 'Marina', caption: 'worries about', bidirectional: false, event_ids: [later!.id] },
        { id: chess.id, from: 'Me', to: 'Marina', caption: 'plays chess with', bidirectional: false, event_ids: [later!.id] },
      ],
    }),
  );

  assert.deepEqual(codes(result), ['caption_conflict', 'caption_conflict']);
  assert.equal(ctx.store.entities.get(aaron.id)!.description, 'closer friend now');
  assert.equal(ctx.store.entities.get(aaron.id)!.caption, 'Aaron');
  assert.equal(chess.caption, 'plays chess with');
  assert.equal(chess.weight, 2);
});

test('captions are words, not notation or punctuation soup', () => {
  const ctx = context();
  seedMe(ctx);
  const [event] = day(ctx, ['coding']);

  const refusedEntityCaptions = ['Birds (Movie', 'A (B) (C)', 'Me, the author', 'Birds ()'];
  for (const caption of refusedEntityCaptions) {
    const result = applyMutations(
      ctx,
      mutations({ entities: [{ caption, description: 'x', event_ids: [event!.id] }] }),
    );
    assert.deepEqual(codes(result), ['invalid_caption'], `entity caption ${JSON.stringify(caption)}`);
  }

  const acceptedEntityCaptions = ['Birds (Movie)', 'Super Productivity (SP)', 'Ernährungsberater', 'Self-reflection'];
  for (const caption of acceptedEntityCaptions) {
    const result = applyMutations(
      ctx,
      mutations({ entities: [{ caption, description: 'x', event_ids: [event!.id] }] }),
    );
    assert.deepEqual(codes(result), [], `entity caption ${JSON.stringify(caption)}`);
  }

  const edge = (caption: string) =>
    applyMutations(
      ctx,
      mutations({
        edges: [{ from: 'Me', to: 'Birds (Movie)', caption, bidirectional: false, event_ids: [event!.id] }],
      }),
    );

  for (const caption of ['Me --starts--> Coding agent', 'likes (a lot)', 'a - b', 'a--b', 'likes: it', 'café ☕']) {
    const result = edge(caption);
    assert.deepEqual(codes(result), ['invalid_caption'], `edge caption ${JSON.stringify(caption)}`);
    assert.match(result.refusals[0]!.message, /rendering/);
  }

  assert.deepEqual(codes(edge("can't ask for help")), []);
  assert.deepEqual(codes(edge('plays table-tennis with')), []);
});
