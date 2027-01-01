/**
 * Checks the answer of the compile agent and applies what it accepts. Nothing is coerced, guessed
 * or silently dropped: a change is applied as it is, or refused with a reason.
 * SPEC: ../../specs/compilation.md → Refusals.
 */

import { record } from './apply.ts';
import type { Compilation } from './apply.ts';
import { captionProblem, normalizeCaption, repeatsCaption, slugify, tidy } from './captions.ts';
import { entityIdOf } from './changes.ts';
import type { ChangeBody } from './changes.ts';
import { deriveEdges } from './derive.ts';
import type { EdgeView } from './derive.ts';
import { AUTHOR_ID, isValidDate, sameExpectation } from './types.ts';
import type { Edge, EntityNode, Expectation, Graph } from './types.ts';

type ProposedExpectation = {
  expectation?: 'durable' | 'temporary' | 'none' | null;
  until?: string | null;
};
type Caused = { event_ids?: string[] };

export type ProposedNewEntity = Caused & { caption: string; description?: string };
export type ProposedEntityChange = Caused & { id: string; reason?: string; caption?: string; description?: string };
export type ProposedNewEdge = Caused & ProposedExpectation & {
  from: string;
  to: string;
  caption: string;
  bidirectional?: boolean;
};
export type ProposedAssertion = Caused & ProposedExpectation & { id: string };
export type ProposedEnding = Caused & { id: string; reason?: string };
export type ProposedRevival = Caused & ProposedExpectation & { id: string };

/** What the compile agent answers. Unknown keys are still there, so that they can be refused. */
export type Answer = {
  new_entities: ProposedNewEntity[];
  changed_entities: ProposedEntityChange[];
  new_edges: ProposedNewEdge[];
  asserted_edges: ProposedAssertion[];
  end_edges: ProposedEnding[];
  revive_edges: ProposedRevival[];
};

/** The keys the compile agent may use, by the list they are in. */
const KEYS = {
  new_entities: ['caption', 'description', 'event_ids'],
  changed_entities: ['id', 'reason', 'caption', 'description', 'event_ids'],
  new_edges: ['from', 'to', 'caption', 'bidirectional', 'expectation', 'until', 'event_ids'],
  asserted_edges: ['id', 'expectation', 'until', 'event_ids'],
  end_edges: ['id', 'reason', 'event_ids'],
  revive_edges: ['id', 'expectation', 'until', 'event_ids'],
} as const;

type List = keyof typeof KEYS;
const LISTS = Object.keys(KEYS) as List[];

export type RefusalCode =
  | 'unknown_key'
  | 'missing_event_ids'
  | 'unknown_entity_id'
  | 'unknown_edge_id'
  | 'unknown_entity'
  | 'event_as_entity'
  | 'empty_caption'
  | 'invalid_caption'
  | 'empty_description'
  | 'caption_conflict'
  | 'second_author'
  | 'entity_unchanged'
  | 'self_edge'
  | 'caption_repeats_entity'
  | 'ended_edge'
  | 'edge_unchanged'
  | 'edge_already_ended'
  | 'edge_not_ended'
  | 'temporary_without_until'
  | 'until_without_temporary'
  | 'invalid_until'
  | 'double_target'
  | 'end_assert_conflict';

export type Refusal = {
  date: string;
  round: number;
  /** The list of the answer the change was in, and its position there. */
  where: List | 'answer';
  index: number;
  /** The refused change, as the compile agent wrote it. */
  change: unknown;
  code: RefusalCode;
  /** The rule the change broke. */
  rule: string;
  /** What to do instead. */
  instead: string;
};

export type OutcomeCode =
  | 'event_created'
  | 'entity_created'
  | 'entity_updated'
  | 'edge_created'
  | 'edge_asserted'
  | 'edge_ended'
  | 'edge_revived';

export type Outcome = {
  date: string;
  round: number;
  code: OutcomeCode;
  id: string;
  summary: string;
};

type Problem = { code: RefusalCode; rule: string; instead: string };

class Refused extends Error {
  problem: Problem;
  constructor(code: RefusalCode, rule: string, instead: string) {
    super(code);
    this.problem = { code, rule, instead };
  }
}

function refuse(code: RefusalCode, rule: string, instead: string): never {
  throw new Refused(code, rule, instead);
}

/** A valid change to one edge, before conflicts between changes are looked at. */
type EdgeStep = {
  where: List;
  index: number;
  /** Equal for two changes to the same edge, also when neither of them has created it yet. */
  target: string;
  eventIds: string[];
  body: () => ChangeBody;
};

export function applyAnswer(
  compilation: Compilation,
  answer: Answer,
): { outcomes: Outcome[]; refusals: Refusal[] } {
  const { graph, date, round } = compilation;
  const outcomes: Outcome[] = [];
  const refusals: Refusal[] = [];

  const refused = (where: Refusal['where'], index: number, change: unknown, problem: Problem): void => {
    refusals.push({ date, round, where, index, change, ...problem });
  };
  /** Runs `step` for every change of a list. A refusal skips the change and nothing else. */
  const each = <L extends List>(where: L, step: (change: Answer[L][number], index: number, eventIds: string[]) => void): void => {
    answer[where].forEach((change, index) => {
      try {
        checkKeys(change, KEYS[where]);
        step(change, index, checkEventIds(compilation, change.event_ids));
      } catch (error) {
        if (!(error instanceof Refused)) throw error;
        refused(where, index, change, error.problem);
      }
    });
  };

  for (const [key, value] of Object.entries(answer)) {
    if ((LISTS as string[]).includes(key)) continue;
    refused('answer', 0, { [key]: value }, unknownKeys([key], LISTS));
  }

  // Entities first: an edge of the same answer may name an entity that is created here.
  const entityTargets = new Set<string>();
  const applyEntity = (body: ChangeBody, eventIds: string[]): void => {
    record(compilation, body, eventIds);
    const id = entityIdOf(body)!;
    entityTargets.add(id);
    outcomes.push({
      date,
      round,
      code: body.op === 'entity.create' ? 'entity_created' : 'entity_updated',
      id,
      summary: describeEntity(graph.entities.get(id)!),
    });
  };
  each('new_entities', (change, _index, eventIds) => applyEntity(checkNewEntity(graph, change, entityTargets), eventIds));
  each('changed_entities', (change, _index, eventIds) => applyEntity(checkEntityChange(graph, change, entityTargets), eventIds));

  // Every edge is resolved against the graph as it is now, so that the order does not count.
  const edges = deriveEdges(graph, compilation.log);
  const steps: EdgeStep[] = [];
  each('new_edges', (change, index, eventIds) => {
    steps.push({ where: 'new_edges', index, eventIds, ...checkNewEdge(graph, edges, change, eventIds) });
  });
  each('asserted_edges', (change, index, eventIds) => {
    steps.push({ where: 'asserted_edges', index, eventIds, ...checkAssertion(graph, edgeById(edges, change.id), change, eventIds) });
  });
  each('end_edges', (change, index, eventIds) => {
    const edge = edgeById(edges, change.id);
    if (edge.ended) {
      refuse(
        'edge_already_ended',
        `only a current edge can end; ${edge.id} ended ${edge.ended.date} by ${edge.ended.eventId}`,
        'leave this change out',
      );
    }
    const reason = change.reason?.trim();
    steps.push({
      where: 'end_edges',
      index,
      eventIds,
      target: edge.id,
      body: () => ({ op: 'edge.end', edge_id: edge.id, ...(reason ? { reason } : {}) }),
    });
  });
  each('revive_edges', (change, index, eventIds) => {
    const edge = edgeById(edges, change.id);
    if (!edge.ended) {
      refuse(
        'edge_not_ended',
        `only an ended edge can be revived; ${edge.id} is current`,
        `name ${edge.id} in "asserted_edges" to assert it, or leave this change out`,
      );
    }
    const expectation = checkExpectation(change);
    steps.push({
      where: 'revive_edges',
      index,
      eventIds,
      target: edge.id,
      body: () => ({ op: 'edge.revive', edge_id: edge.id, ...(expectation ? { expectation } : {}) }),
    });
  });

  const endTargets = new Set(steps.filter((step) => step.where === 'end_edges').map((step) => step.target));
  const assertTargets = new Set(steps.filter((step) => ['new_edges', 'asserted_edges'].includes(step.where)).map((step) => step.target));
  const taken = new Set<string>();
  for (const { where, index, target, eventIds, body } of steps) {
    if (endTargets.has(target) && assertTargets.has(target)) {
      refused(where, index, answer[where][index], {
        code: 'end_assert_conflict',
        rule: `one answer cannot both assert and end ${target}`,
        instead: 'decide whether the edge still holds after this entry, and send only that change',
      });
      continue;
    }
    if (taken.has(target)) {
      refused(where, index, answer[where][index], {
        code: 'double_target',
        rule: 'one answer holds at most one change per edge, and an earlier change is about this edge',
        instead: 'leave this change out, or merge the "event_ids" of both into one change',
      });
      continue;
    }
    taken.add(target);
    const change = body();
    record(compilation, change, eventIds);
    outcomes.push({ date, round, ...outcomeOf(graph, change) });
  }

  const order = ['answer', ...LISTS];
  refusals.sort((a, b) => order.indexOf(a.where) - order.indexOf(b.where) || a.index - b.index);
  return { outcomes, refusals };
}

/* ------------------------------------------------------------------ every change */

function unknownKeys(found: string[], allowed: readonly string[]): Problem {
  return {
    code: 'unknown_key',
    rule: `only these keys exist here: ${allowed.join(', ')}. Unknown: ${found.join(', ')}`,
    instead: 'send the change again with the keys of the output shape only',
  };
}

function checkKeys(change: object, allowed: readonly string[]): void {
  const found = Object.keys(change).filter((key) => !allowed.includes(key));
  if (found.length === 0) return;
  const { code, rule, instead } = unknownKeys(found, allowed);
  refuse(code, rule, instead);
}

function checkEventIds({ graph, eventIds }: Compilation, raw: string[] | undefined): string[] {
  const ids = [...new Set((raw ?? []).map((id) => id.trim()).filter(Boolean))];
  const foreign = ids.filter((id) => !eventIds.includes(id));
  if (ids.length > 0 && foreign.length === 0) return ids;
  const legal = eventIds.map((id) => `${id}: ${graph.events.get(id)!.description}`).join(' | ');
  return refuse(
    'missing_event_ids',
    'every change names the events of this entry that caused it in "event_ids"' +
      (foreign.length > 0 ? `; not an event of this entry: ${foreign.join(', ')}` : ''),
    `use the ids of these events: ${legal || '(this entry has no events, so it changes nothing)'}`,
  );
}

function checkCaption(raw: string, kind: 'entity' | 'edge'): string {
  const caption = tidy(raw);
  if (!caption) {
    refuse('empty_caption', `an ${kind} needs a caption`, 'write the caption, or leave the change out');
  }
  const problem = captionProblem(caption, kind);
  if (problem) {
    refuse(
      'invalid_caption',
      `the caption "${caption}" ${problem}`,
      kind === 'edge'
        ? 'write only the phrase between the dashes of "from --caption--> to": letters, digits, spaces, apostrophes and single internal hyphens'
        : 'use letters, digits, spaces, apostrophes, single internal hyphens and at most one parenthesised group',
    );
  }
  return caption;
}

/* ---------------------------------------------------------------------- entities */

function checkNewEntity(graph: Graph, change: ProposedNewEntity, targets: Set<string>): ChangeBody {
  const caption = checkCaption(change.caption, 'entity');
  if (isAuthorCaption(caption)) refuseSecondAuthor();

  const entity = entityByCaption(graph, caption);
  if (entity && targets.has(entity.id)) refuseDoubleTarget(entity);
  if (entity) {
    refuse(
      'caption_conflict',
      `the caption "${caption}" belongs to ${describeEntity(entity)}, which exists already`,
      `name it in edges by its id ${entity.id}, and list it under "changed_entities" only if its meaning changed`,
    );
  }
  const description = tidy(change.description ?? '');
  if (!description) {
    refuse(
      'empty_description',
      `the new entity "${caption}" has no description`,
      'write what it is and why it matters to me',
    );
  }
  return { op: 'entity.create', entity: { id: newEntityId(graph, caption), caption, description } };
}

function checkEntityChange(graph: Graph, change: ProposedEntityChange, targets: Set<string>): ChangeBody {
  const id = change.id.trim();
  const entity = graph.entities.get(id);
  if (!entity) {
    return refuse(
      'unknown_entity_id',
      `there is no entity "${id}"; only ids in the read model exist`,
      'create a new entity under "new_entities", without an "id". Entities with a similar caption: ' +
        similarEntities(graph, change.caption ?? id.replace(/^ent_/, '')),
    );
  }
  const caption = change.caption === undefined ? entity.caption : checkCaption(change.caption, 'entity');
  const description = change.description === undefined ? entity.description : tidy(change.description);
  if (!description) {
    refuse(
      'empty_description',
      `the description of ${describeEntity(entity)} is empty`,
      'write the description, or omit "description" to leave it unchanged',
    );
  }
  if (isAuthorCaption(caption) && entity.id !== AUTHOR_ID) refuseSecondAuthor();
  if (targets.has(entity.id)) refuseDoubleTarget(entity);

  const renames = normalizeCaption(caption) !== normalizeCaption(entity.caption);
  const clash = renames ? entityByCaption(graph, caption) : undefined;
  if (clash) {
    refuse(
      'caption_conflict',
      `the caption "${caption}" belongs to ${describeEntity(clash)}`,
      'choose a caption no other entity has, for example with a disambiguation in parentheses',
    );
  }
  const redescribes = description !== entity.description;
  if (!renames && !redescribes) {
    refuse(
      'entity_unchanged',
      `${describeEntity(entity)} would stay as it is`,
      'leave this change out; edges already connect an entity to the events that touch it',
    );
  }
  const reason = change.reason?.trim();
  return {
    op: 'entity.update',
    entity_id: entity.id,
    ...(reason ? { reason } : {}),
    ...(renames ? { caption } : {}),
    ...(redescribes ? { description } : {}),
  };
}

function isAuthorCaption(caption: string): boolean {
  return ['me', 'i'].includes(normalizeCaption(caption));
}

function refuseSecondAuthor(): never {
  return refuse(
    'second_author',
    `there is exactly one entity for the author, ${AUTHOR_ID}`,
    `use ${AUTHOR_ID} for the author, and leave this change out if ${AUTHOR_ID} does not change`,
  );
}

function refuseDoubleTarget(entity: EntityNode): never {
  return refuse(
    'double_target',
    `one answer holds at most one change per entity, and an earlier change is about ${describeEntity(entity)}`,
    'leave this change out, or merge both into one change',
  );
}

export function entityByCaption(graph: Graph, caption: string): EntityNode | undefined {
  const wanted = normalizeCaption(caption);
  return [...graph.entities.values()].find((entity) => normalizeCaption(entity.caption) === wanted);
}

function newEntityId(graph: Graph, caption: string): string {
  const base = `ent_${slugify(caption)}`;
  let id = base;
  for (let suffix = 2; graph.entities.has(id); suffix++) id = `${base}-${suffix}`;
  return id;
}

function similarEntities(graph: Graph, caption: string): string {
  const wanted = normalizeCaption(caption);
  const words = wanted.split(' ').filter((word) => word.length > 2);
  const found = [...graph.entities.values()].filter((entity) => {
    const other = normalizeCaption(entity.caption);
    return other.includes(wanted) || wanted.includes(other) || words.some((word) => other.includes(word));
  });
  return found.slice(0, 5).map(describeEntity).join(', ') || 'none';
}

/* ------------------------------------------------------------------------- edges */

function checkNewEdge(
  graph: Graph,
  edges: Map<string, EdgeView>,
  change: ProposedNewEdge,
  eventIds: string[],
): Pick<EdgeStep, 'target' | 'body'> {
  const caption = checkCaption(change.caption, 'edge');
  const from = checkEntityOfEdge(graph, change.from, 'from');
  const to = checkEntityOfEdge(graph, change.to, 'to');
  if (from.id === to.id) {
    refuse('self_edge', `an edge connects two different entities, and both are ${from.id}`, 'name two entities, or leave the change out');
  }
  const wanted = { from: from.id, to: to.id, caption, bidirectional: change.bidirectional ?? false };

  // A new edge that the read model has already is an assertion of that edge.
  const same = [...edges.values()].find(
    (edge) => connectsAlike(edge, wanted) && normalizeCaption(edge.caption) === normalizeCaption(caption),
  );
  if (same) return checkAssertion(graph, same, change, eventIds);

  const repeated = [from, to].find((entity) => repeatsCaption(caption, entity.caption));
  if (repeated) {
    refuse(
      'caption_repeats_entity',
      `the caption of an edge never repeats the caption of its entities, and "${caption}" repeats "${repeated.caption}"`,
      `remove the word "${repeated.caption}" from the caption: cut the caption short or say it in other words, ` +
        'because the two entities already supply subject and object, as in Me --invests in--> Pottery',
    );
  }
  const expectation = checkExpectation(change);
  const ends = wanted.bidirectional ? [from.id, to.id].sort() : [from.id, to.id];
  return {
    target: ['a new edge', ...ends, normalizeCaption(caption), wanted.bidirectional].join(' | '),
    body: () => ({
      op: 'edge.create',
      edge: { id: newEdgeId(graph, wanted), ...wanted, ...(expectation ? { expectation } : {}) },
    }),
  };
}

function checkAssertion(
  graph: Graph,
  edge: EdgeView,
  change: ProposedExpectation,
  eventIds: string[],
): Pick<EdgeStep, 'target' | 'body'> {
  if (edge.ended) {
    refuse(
      'ended_edge',
      `an ended edge is revived by its id only, and ${describeEdge(graph, edge)} ended ${edge.ended.date}`,
      `if an event of this entry shows that it holds again, name ${edge.id} in "revive_edges"; otherwise leave the change out`,
    );
  }
  const stated = checkExpectation(change);
  const changes = stated !== undefined && !sameExpectation(stated ?? undefined, edge.expectation);
  if (!changes && eventIds.every((eventId) => edge.assertedBy.includes(eventId))) {
    refuse(
      'edge_unchanged',
      `an event asserts an edge once, and ${eventIds.join(', ')} already asserted ${describeEdge(graph, edge)}`,
      'leave this change out',
    );
  }
  return {
    target: edge.id,
    body: () => ({ op: 'edge.assert', edge_id: edge.id, ...(changes ? { expectation: stated } : {}) }),
  };
}

/** The stated expectation: undefined when the change states none, null when it states "none". */
function checkExpectation(change: ProposedExpectation): Expectation | null | undefined {
  const until = change.until?.trim();
  if (change.expectation === 'temporary') {
    if (!until) {
      refuse(
        'temporary_without_until',
        'a temporary expectation has a date in "until"',
        'give the announced or inferred date as YYYY-MM-DD, or leave "expectation" out',
      );
    }
    if (!isValidDate(until)) {
      refuse('invalid_until', `"until" is a date, and "${until}" is none`, 'write the date as YYYY-MM-DD');
    }
    return { kind: 'temporary', until };
  }
  if (until) {
    refuse(
      'until_without_temporary',
      'only a temporary expectation has a date',
      'leave "until" out, or set "expectation" to "temporary"',
    );
  }
  if (change.expectation === 'durable') return { kind: 'durable' };
  return change.expectation === 'none' ? null : undefined;
}

/** An entity id or the exact caption of an entity. Nothing is created from an edge. */
function checkEntityOfEdge(graph: Graph, raw: string, end: 'from' | 'to'): EntityNode {
  const value = raw.trim();
  if (graph.events.has(value)) {
    refuse(
      'event_as_entity',
      `an edge of yours connects two entities, and "${end}" is the event ${value}`,
      'name the event in "event_ids"; the compiler writes every edge from an event',
    );
  }
  const entity = graph.entities.get(value) ?? (value ? entityByCaption(graph, value) : undefined);
  if (entity) return entity;
  return refuse(
    'unknown_entity',
    `"${end}" names an existing entity, and there is no entity "${value}"`,
    'create it under "new_entities" in the same answer and name it here by its exact caption; ' +
      `or name an entity of the read model. Similar: ${value ? similarEntities(graph, value) : 'none'}`,
  );
}

function edgeById(edges: Map<string, EdgeView>, raw: string): EdgeView {
  const edge = edges.get(raw.trim());
  if (edge) return edge;
  return refuse(
    'unknown_edge_id',
    `there is no edge "${raw.trim()}"; only ids in the read model exist`,
    'use the id of an edge in the read model, or list a new edge under "new_edges", without an id',
  );
}

type Connection = Pick<Edge, 'from' | 'to' | 'bidirectional'>;

/** The same entities in the same direction. A bidirectional edge has no direction. */
function connectsAlike(a: Connection, b: Connection): boolean {
  if (a.bidirectional !== b.bidirectional) return false;
  return (a.from === b.from && a.to === b.to) || (a.bidirectional && a.from === b.to && a.to === b.from);
}

function newEdgeId(graph: Graph, { from, to, bidirectional }: Connection): string {
  const base = bidirectional ? `edg_${[from, to].sort().join('--')}--bi` : `edg_${from}--${to}`;
  let id = base;
  for (let suffix = 2; graph.edges.has(id); suffix++) id = `${base}-${suffix}`;
  return id;
}

/* ------------------------------------------------------------------ descriptions */

function describeEntity(entity: EntityNode): string {
  return `${entity.id} "${entity.caption}"`;
}

function describeEdge(graph: Graph, edge: Edge): string {
  const name = (id: string): string => graph.entities.get(id)?.caption ?? id;
  return `${edge.id} ${name(edge.from)} ${edge.bidirectional ? '<' : ''}--${edge.caption}--> ${name(edge.to)}`;
}

export function describeExpectation(expectation: Expectation | null | undefined): string {
  if (!expectation) return 'no expectation';
  return expectation.kind === 'durable' ? 'durable' : `temporary until ${expectation.until}`;
}

function outcomeOf(graph: Graph, change: ChangeBody): Pick<Outcome, 'code' | 'id' | 'summary'> {
  const about = (code: OutcomeCode, id: string, expectation?: Expectation | null): Pick<Outcome, 'code' | 'id' | 'summary'> => ({
    code,
    id,
    summary: describeEdge(graph, graph.edges.get(id)!) + (expectation === undefined ? '' : `, ${describeExpectation(expectation)}`),
  });
  switch (change.op) {
    case 'edge.create':
      return about('edge_created', change.edge.id, change.edge.expectation);
    case 'edge.assert':
      return about('edge_asserted', change.edge_id, change.expectation);
    case 'edge.end':
      return about('edge_ended', change.edge_id);
    case 'edge.revive':
      return about('edge_revived', change.edge_id, change.expectation);
    default:
      throw new Error(`${change.op} is not a change to an edge`);
  }
}
