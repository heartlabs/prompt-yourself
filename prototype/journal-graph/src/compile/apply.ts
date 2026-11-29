import type { EdgeNode, EntityNode, EventNode, GraphStore } from './graph.ts';
import type { Mutations } from './model.ts';
import { isValidDate, normalizeCaption, slugify } from './ids.ts';
import { emptyEdgeState, type EdgeState } from './state.ts';

export type ChangelogEntry = {
  /** 2 = edges carry no status or counts; they are folded from this log. */
  v: 2;
  seq: number;
  at: string;
  /** Mutation round of the day (0 = first attempt, 1..3 = repair rounds). */
  round: number;
  op: string;
  target: { kind: 'event' | 'entity' | 'edge'; id: string };
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  event_ids: string[];
  reason?: string;
};

export type RefusalCode =
  | 'unknown_entity_id'
  | 'unknown_edge_id'
  | 'unknown_entity_reference'
  | 'event_endpoint_not_allowed'
  | 'empty_caption'
  | 'invalid_caption'
  | 'empty_description'
  | 'missing_event_ids'
  | 'end_assert_conflict'
  | 'caption_conflict'
  | 'caption_immutable'
  | 'caption_names_endpoint'
  | 'ended_relation'
  | 'edge_already_ended'
  | 'edge_not_ended'
  | 'temporary_without_expiry'
  | 'expiry_without_expectation'
  | 'invalid_expiry'
  | 'identity_change'
  | 'self_edge'
  | 'compiler_owned_edge'
  | 'batch_conflict'
  | 'entity_unchanged'
  | 'edge_unchanged';

export type OutcomeCode =
  | 'entity_created'
  | 'entity_updated'
  | 'edge_created'
  | 'edge_asserted'
  | 'edge_expectation'
  | 'edge_revived'
  | 'edge_ended';

export type MutationSlot = 'entity' | 'edge' | 'end_edge' | 'revive_edge';

export type Refusal = {
  date: string;
  round: number;
  where: MutationSlot;
  /** Index inside that slot's array. */
  index: number;
  code: RefusalCode;
  message: string;
};

export type Outcome = {
  date: string;
  round: number;
  where: MutationSlot;
  index: number;
  code: OutcomeCode;
  /** Target id (the created entity/edge for creations). */
  id: string;
  summary: string;
};

export type ApplyContext = {
  store: GraphStore;
  changelog: ChangelogEntry[];
  date: string;
  round: number;
  /** Ids of the events extracted for this day: the only legal `event_ids`. */
  dayEventIds: string[];
  /** edge id -> event ids that already touched it today (across repair rounds). */
  touched: Map<string, Set<string>>;
  /** edge id -> derived status and evidence, kept in step with the log as it is written. */
  edges: Map<string, EdgeState>;
  now: () => string;
};

export type ApplyResult = { outcomes: Outcome[]; refusals: Refusal[] };

const MAX_EVENTS_PER_ENTRY = 150;

export function applyEvents(ctx: ApplyContext, descriptions: string[]): EventNode[] {
  const created: EventNode[] = [];
  for (const raw of descriptions.slice(0, MAX_EVENTS_PER_ENTRY)) {
    // No abbreviation: the event text is stored exactly as the model wrote it
    // (only whitespace is collapsed).
    const description = tidy(raw);
    if (!description) continue;
    const event = ctx.store.addEvent(ctx.date, description);
    log(ctx, 'event.create', { kind: 'event', id: event.id }, null, {
      datestamp: event.datestamp,
      description: event.description,
      seq: event.seq,
    }, []);
    created.push(event);
  }
  return created;
}

export function seedAuthor(ctx: ApplyContext): EntityNode {
  const existing = ctx.store.findEntityByCaption('Me') ?? ctx.store.findEntityByCaption('I');
  if (existing) return existing;
  // Compiler-owned write: not subject to agent validation.
  return createEntity(ctx, 'Me', 'I am the author of this journal; everything in it is my own experience.', []);
}

/**
 * Classify the batch against a clone, then replay only the accepted mutations on
 * the real graph. A refused mutation is never partially applied; accepted ones
 * stay applied even when their neighbours are refused.
 */
export function applyMutations(ctx: ApplyContext, mutations: Mutations): ApplyResult {
  const excluded = new Set<string>();
  for (let attempt = 0; attempt < 8; attempt++) {
    const preview = runBatch(cloneContext(ctx), mutations, excluded);
    if (preview.retro.length === 0) break;
    const before = excluded.size;
    for (const key of preview.retro) excluded.add(key);
    if (excluded.size === before) break;
  }
  const result = runBatch(ctx, mutations, excluded);
  return { outcomes: result.outcomes, refusals: result.refusals };
}

/**
 * Every event that created/updated an entity (or touched an edge) gets one
 * compiler-owned "builds" edge to that entity. Derived from the day's changelog,
 * so it also covers mutations the model did not express as edges.
 */
export function deriveBuildsEdges(ctx: ApplyContext, changelogStart: number): number {
  const pairs = new Map<string, { eventId: string; entityId: string }>();

  for (const entry of ctx.changelog.slice(changelogStart)) {
    if (entry.op === 'event.create' || entry.event_ids.length === 0) continue;

    const entityIds: string[] = [];
    if (entry.target.kind === 'entity') {
      entityIds.push(entry.target.id);
    } else if (entry.target.kind === 'edge') {
      const edge = ctx.store.edges.get(entry.target.id);
      if (edge) {
        if (ctx.store.entities.has(edge.from)) entityIds.push(edge.from);
        if (ctx.store.entities.has(edge.to)) entityIds.push(edge.to);
      }
    }

    for (const entityId of entityIds) {
      for (const eventId of entry.event_ids) {
        pairs.set(`${eventId}->${entityId}`, { eventId, entityId });
      }
    }
  }

  let created = 0;
  for (const { eventId, entityId } of pairs.values()) {
    const id = `edg_${eventId}--${entityId}`;
    if (ctx.store.edges.has(id)) continue;
    const edge: EdgeNode = {
      type: 'edge',
      id,
      from: eventId,
      to: entityId,
      caption: 'builds',
      bidirectional: false,
    };
    ctx.store.edges.set(id, edge);
    log(ctx, 'edge.create', { kind: 'edge', id }, null, {
      from: eventId,
      to: entityId,
      caption: 'builds',
    }, [eventId]);
    created++;
  }
  return created;
}

type Run = { outcomes: Outcome[]; refusals: Refusal[]; retro: string[] };

/** Sequential classify + apply. Only ever called with a (clone or real) context. */
function runBatch(ctx: ApplyContext, mutations: Mutations, excluded: Set<string>): Run {
  const outcomes: Outcome[] = [];
  const refusals: Refusal[] = [];
  const retro: string[] = [];

  /** entity/edge id -> key of the mutation that already targets it in this batch. */
  const entityTargets = new Map<string, string>();
  const edgeTargets = new Map<string, string>();
  /** edge id -> key of the edge mutation that asserted (created/asserted) it. */
  const assertedBy = new Map<string, string>();
  /** edge id -> key of the end mutation that ended it in this batch. */
  const endedBy = new Map<string, string>();
  /** edge id -> key of the revive mutation that revived it in this batch. */
  const revivedBy = new Map<string, string>();

  const refuse = (where: MutationSlot, index: number, code: RefusalCode, message: string): void => {
    refusals.push({ date: ctx.date, round: ctx.round, where, index, code, message });
  };

  const eventIdsOf = (
    where: MutationSlot,
    index: number,
    raw: string[] | undefined,
  ): string[] | null => {
    const ids = [...new Set((raw ?? []).map((id) => id.trim()).filter(Boolean))];
    if (ids.length === 0) {
      refuse(
        where,
        index,
        'missing_event_ids',
        `no event_ids: every mutation must name the event(s) of this day that caused it. ` +
          `Today's events: ${describeDayEvents(ctx)}`,
      );
      return null;
    }
    const foreign = ids.filter((id) => !ctx.dayEventIds.includes(id));
    if (foreign.length > 0) {
      refuse(
        where,
        index,
        'missing_event_ids',
        `event_ids not extracted for this day: ${foreign.join(', ')}. ` +
          `Today's events: ${describeDayEvents(ctx)}`,
      );
      return null;
    }
    return ids;
  };

  /* ------------------------------------------------------------------ entities */

  mutations.entities.forEach((mutation, index) => {
    const key = `entity:${index}`;
    if (excluded.has(key)) return;

    const eventIds = eventIdsOf('entity', index, mutation.event_ids);
    if (!eventIds) return;

    const caption = tidy(mutation.caption);
    if (!caption) {
      refuse('entity', index, 'empty_caption', 'an entity needs a non-empty caption');
      return;
    }
    const captionIssue = captionProblem(caption, 'entity');
    if (captionIssue) {
      refuse('entity', index, 'invalid_caption', `"${caption}" ${captionIssue}`);
      return;
    }
    const description =
      mutation.description === undefined ? undefined : tidy(mutation.description);
    if (description !== undefined && !description) {
      refuse(
        'entity',
        index,
        'empty_description',
        `"${caption}" was given an empty description; omit "description" to leave it unchanged`,
      );
      return;
    }

    let entity: EntityNode | undefined;
    const rawId = mutation.id?.trim();
    if (rawId) {
      entity = ctx.store.entities.get(rawId);
      if (!entity) {
        refuse(
          'entity',
          index,
          'unknown_entity_id',
          `no entity ${rawId}. Only ids that appear in the catalog exist; omit "id" to create a new entity. ` +
            `Similar entities: ${similarCaptions(ctx.store, normalizeCaption(caption))}`,
        );
        return;
      }
    } else {
      entity = ctx.store.findEntityByCaption(caption);
    }

    if (entity) {
      const previous = entityTargets.get(entity.id);
      if (previous) {
        refuse(
          'entity',
          index,
          'batch_conflict',
          `entity ${entity.id} ("${entity.caption}") is already targeted by mutation ${previous} in this batch; one mutation per entity per batch`,
        );
        return;
      }

      const rename = normalizeCaption(caption) !== normalizeCaption(entity.caption);
      if (rename) {
        const clash = findEntityByCaptionExcluding(ctx.store, caption, entity.id);
        if (clash) {
          refuse(
            'entity',
            index,
            'caption_conflict',
            `caption "${caption}" is already used by ${clash.id} ("${clash.caption}"); pick a disambiguated caption instead of renaming onto an existing entity`,
          );
          return;
        }
      }
      const descriptionChange = description !== undefined && description !== entity.description;

      if (!rename && !descriptionChange) {
        refuse(
          'entity',
          index,
          'entity_unchanged',
          `entity ${entity.id} ("${entity.caption}") would not change: same caption, no new description. ` +
            `Only include entities you create or change; event→entity edges are derived by the compiler. ` +
            `Pass "id": "${entity.id}" to rename it explicitly.`,
        );
        return;
      }

      if (descriptionChange || rename) {
        entityTargets.set(entity.id, key);
        const updated: EntityNode = { ...entity };
        if (descriptionChange) {
          const beforeDescription = entity.description;
          updated.description = description!;
          log(
            ctx,
            'entity.update_description',
            { kind: 'entity', id: entity.id },
            { description: beforeDescription },
            { description: updated.description },
            eventIds,
          );
        }
        if (rename) {
          log(
            ctx,
            'entity.update_caption',
            { kind: 'entity', id: entity.id },
            { caption: entity.caption },
            { caption },
            eventIds,
          );
          updated.caption = caption;
        }
        ctx.store.entities.set(entity.id, updated);
      }
      outcomes.push({
        date: ctx.date,
        round: ctx.round,
        where: 'entity',
        index,
        code: 'entity_updated',
        id: entity.id,
        summary: `${entity.id} "${caption}"`,
      });
      return;
    }

    // Creation: a new entity without a definition is fishy.
    if (!description) {
      refuse(
        'entity',
        index,
        'empty_description',
        `new entity "${caption}" needs a description (what it is and why it matters to me)`,
      );
      return;
    }

    const node = createEntity(ctx, caption, description, eventIds);
    entityTargets.set(node.id, key);
    outcomes.push({
      date: ctx.date,
      round: ctx.round,
      where: 'entity',
      index,
      code: 'entity_created',
      id: node.id,
      summary: `${node.id} "${node.caption}"`,
    });
  });

  /* --------------------------------------------------------------------- edges */

  mutations.edges.forEach((mutation, index) => {
    const key = `edge:${index}`;
    if (excluded.has(key)) {
      refuse(
        'edge',
        index,
        'end_assert_conflict',
        'the same relationship is ended by another mutation in this batch; resolve it in one step instead',
      );
      return;
    }

    const eventIds = eventIdsOf('edge', index, mutation.event_ids);
    if (!eventIds) return;

    const caption = tidy(mutation.caption);
    if (!caption) {
      refuse('edge', index, 'empty_caption', 'a relationship needs a non-empty caption');
      return;
    }
    const captionIssue = captionProblem(caption, 'edge');
    if (captionIssue) {
      refuse(
        'edge',
        index,
        'invalid_caption',
        `"${caption}" ${captionIssue}. In the catalog, "from --caption--> to" is only a rendering: the caption is the relationship phrase between the dashes, never entity names, ids, dashes or arrows.`,
      );
      return;
    }

    const from = resolveEntityRef(ctx, mutation.from);
    if (!from.ok) {
      refuse('edge', index, from.code, from.message);
      return;
    }
    const to = resolveEntityRef(ctx, mutation.to);
    if (!to.ok) {
      refuse('edge', index, to.code, to.message);
      return;
    }
    if (from.entity.id === to.entity.id) {
      refuse(
        'edge',
        index,
        'self_edge',
        `"${caption}" connects ${from.entity.id} to itself; a relationship needs two different entities`,
      );
      return;
    }
    const named = namesEndpoint(caption, from.entity) ?? namesEndpoint(caption, to.entity);
    if (named) {
      refuse(
        'edge',
        index,
        'caption_names_endpoint',
        `"${caption}" repeats the caption of ${named.id} ("${named.caption}"). The endpoints already supply subject and ` +
          `object: write only the predicate phrase ("invests in" for Me --invests in--> Pottery).`,
      );
      return;
    }

    const bidirectional = mutation.bidirectional ?? false;
    const rawId = mutation.id?.trim();

    let edge: EdgeNode | undefined;
    if (rawId) {
      edge = ctx.store.edges.get(rawId);
      if (!edge) {
        refuse(
          'edge',
          index,
          'unknown_edge_id',
          `no edge ${rawId}. Only ids from the catalog exist; omit "id" to create a new relationship.`,
        );
        return;
      }
      if (edge.caption === 'builds') {
        refuse(
          'edge',
          index,
          'compiler_owned_edge',
          `${edge.id} is a compiler-owned event edge; it cannot be edited`,
        );
        return;
      }
      const sameEnds = edge.bidirectional || bidirectional
        ? (edge.from === from.entity.id && edge.to === to.entity.id) ||
          (edge.from === to.entity.id && edge.to === from.entity.id)
        : edge.from === from.entity.id && edge.to === to.entity.id;
      if (!sameEnds || edge.bidirectional !== bidirectional) {
        refuse(
          'edge',
          index,
          'identity_change',
          `${edge.id} is ${describeEdge(ctx, edge)}; direction and mutuality cannot change in place. ` +
            `End ${edge.id} and create the new relationship.`,
        );
        return;
      }
    } else {
      edge = findEdgeByKey(ctx.store, from.entity.id, to.entity.id, caption, bidirectional);
    }

    if (edge) {
      const previous = edgeTargets.get(edge.id);
      if (previous) {
        refuse(
          'edge',
          index,
          'batch_conflict',
          `edge ${edge.id} is already targeted by mutation ${previous} in this batch; one mutation per relationship per batch`,
        );
        return;
      }

      const conflictKey = endedBy.get(edge.id);
      if (conflictKey) {
        refuse(
          'edge',
          index,
          'end_assert_conflict',
          `${edge.id} is ended by another mutation in this batch; a batch cannot both end and assert the same relationship`,
        );
        retro.push(conflictKey, key);
        return;
      }
      const reviving = revivedBy.get(edge.id);
      if (reviving) {
        refuse(
          'edge',
          index,
          'batch_conflict',
          `${edge.id} is revived by mutation ${reviving} in this batch; leave it to the revival`,
        );
        return;
      }

      // A caption is the claim: it is never rewritten, and restating it does not revive.
      if (normalizeCaption(caption) !== normalizeCaption(edge.caption)) {
        refuse(
          'edge',
          index,
          'caption_immutable',
          `${edge.id} says "${edge.caption}"; a claim is never rewritten. End ${edge.id} and create the new claim as its own relationship.`,
        );
        return;
      }
      const state = stateOf(ctx, edge.id);
      if (state.status === 'ended') {
        refuse(
          'edge',
          index,
          'ended_relation',
          `${describeEdge(ctx, edge)} ended ${state.endedOn ?? 'earlier'}. Restating the caption does not bring it back: ` +
            `if today's event re-establishes the claim, name ${edge.id} in "revive_edges".`,
        );
        return;
      }

      const marker = resolveMarker(edge, mutation);
      if (!marker.ok) {
        refuse('edge', index, marker.code, marker.message);
        return;
      }

      const gained = assertEdge(ctx, edge, eventIds);
      const changesMarker =
        marker.expectation !== edge.expectation || marker.expiry !== edge.expiry;
      if (gained === 0 && !changesMarker) {
        refuse(
          'edge',
          index,
          'edge_unchanged',
          `${describeEdge(ctx, edge)} was already asserted by ${eventIds.join(', ')} today and nothing else changes. ` +
            'Do not restate a relationship for an event that already counted; only include it when a different event of this day asserts it.',
        );
        return;
      }

      edgeTargets.set(edge.id, key);
      assertedBy.set(edge.id, key);

      if (changesMarker) {
        const before = { expectation: edge.expectation, expiry: edge.expiry };
        if (marker.expectation) edge.expectation = marker.expectation;
        else delete edge.expectation;
        if (marker.expiry) edge.expiry = marker.expiry;
        else delete edge.expiry;
        log(
          ctx,
          'edge.expectation',
          { kind: 'edge', id: edge.id },
          before,
          { expectation: edge.expectation, expiry: edge.expiry },
          eventIds,
        );
      }
      if (gained > 0) {
        log(ctx, 'edge.assert', { kind: 'edge', id: edge.id }, null, { caption: edge.caption }, eventIds);
      }
      outcomes.push({
        date: ctx.date,
        round: ctx.round,
        where: 'edge',
        index,
        code: changesMarker ? 'edge_expectation' : 'edge_asserted',
        id: edge.id,
        summary: describeEdge(ctx, edge),
      });
      return;
    }

    const marker = resolveMarker(undefined, mutation);
    if (!marker.ok) {
      refuse('edge', index, marker.code, marker.message);
      return;
    }
    const node = createEdge(ctx, from.entity.id, to.entity.id, caption, bidirectional, marker, eventIds);
    edgeTargets.set(node.id, key);
    assertedBy.set(node.id, key);
    outcomes.push({
      date: ctx.date,
      round: ctx.round,
      where: 'edge',
      index,
      code: 'edge_created',
      id: node.id,
      summary: describeEdge(ctx, node),
    });
  });

  /* ------------------------------------------------------------------ end_edges */

  mutations.end_edges.forEach((mutation, index) => {
    const key = `end_edge:${index}`;
    if (excluded.has(key)) {
      refuse(
        'end_edge',
        index,
        'end_assert_conflict',
        'the same relationship is asserted by another mutation in this batch; resolve it in one step instead',
      );
      return;
    }

    const eventIds = eventIdsOf('end_edge', index, mutation.event_ids);
    if (!eventIds) return;

    const rawId = mutation.id?.trim();
    const edge = rawId ? ctx.store.edges.get(rawId) : undefined;
    if (!edge) {
      refuse(
        'end_edge',
        index,
        'unknown_edge_id',
        `no edge ${rawId || '(empty id)'}. End by the id shown in the catalog; captions do not identify an edge.`,
      );
      return;
    }
    if (edge.caption === 'builds') {
      refuse(
        'end_edge',
        index,
        'compiler_owned_edge',
        `${edge.id} is a compiler-owned event edge; it cannot be ended`,
      );
      return;
    }
    if (endedBy.has(edge.id)) {
      refuse(
        'end_edge',
        index,
        'batch_conflict',
        `${edge.id} is already ended by mutation ${endedBy.get(edge.id)} in this batch`,
      );
      return;
    }
    const conflictKey = assertedBy.get(edge.id);
    if (conflictKey) {
      refuse(
        'end_edge',
        index,
        'end_assert_conflict',
        `${edge.id} is asserted by another mutation in this batch; a batch cannot both assert and end the same relationship`,
      );
      retro.push(conflictKey, key);
      return;
    }
    const state = stateOf(ctx, edge.id);
    if (state.status === 'ended') {
      refuse(
        'end_edge',
        index,
        'edge_already_ended',
        `${edge.id} ended ${state.endedOn ?? 'earlier'}${state.endedBy ? ` (by ${state.endedBy})` : ''}; nothing to end`,
      );
      return;
    }

    state.status = 'ended';
    state.endedBy = eventIds.at(-1);
    state.endedOn = ctx.store.events.get(state.endedBy ?? '')?.datestamp;
    log(
      ctx,
      'edge.end',
      { kind: 'edge', id: edge.id },
      { status: 'current' },
      { status: 'ended', ended_by: state.endedBy },
      eventIds,
      mutation.reason,
    );
    endedBy.set(edge.id, key);
    outcomes.push({
      date: ctx.date,
      round: ctx.round,
      where: 'end_edge',
      index,
      code: 'edge_ended',
      id: edge.id,
      summary: describeEdge(ctx, edge),
    });
  });

  /* --------------------------------------------------------------- revive_edges */

  mutations.revive_edges.forEach((mutation, index) => {
    const key = `revive_edge:${index}`;
    if (excluded.has(key)) {
      refuse('revive_edge', index, 'batch_conflict', 'this revival is contradicted by another mutation in the batch');
      return;
    }

    const eventIds = eventIdsOf('revive_edge', index, mutation.event_ids);
    if (!eventIds) return;

    const rawId = mutation.id?.trim();
    const edge = rawId ? ctx.store.edges.get(rawId) : undefined;
    if (!edge) {
      refuse(
        'revive_edge',
        index,
        'unknown_edge_id',
        `no edge ${rawId || '(empty id)'}. Revive by the id shown in the catalog.`,
      );
      return;
    }
    if (edge.caption === 'builds') {
      refuse(
        'revive_edge',
        index,
        'compiler_owned_edge',
        `${edge.id} is a compiler-owned event edge; it cannot be revived`,
      );
      return;
    }
    if (assertedBy.has(edge.id) || revivedBy.has(edge.id) || endedBy.has(edge.id)) {
      refuse(
        'revive_edge',
        index,
        'batch_conflict',
        `${edge.id} is already targeted by another mutation in this batch; one mutation per relationship per batch`,
      );
      return;
    }

    const state = stateOf(ctx, edge.id);
    if (state.status !== 'ended') {
      refuse(
        'revive_edge',
        index,
        'edge_not_ended',
        `${edge.id} is current; there is nothing to revive. Assert it in "edges" instead.`,
      );
      return;
    }

    const before = { status: 'ended', ended_on: state.endedOn };
    assertEdge(ctx, edge, eventIds);
    state.status = 'current';
    state.endedBy = undefined;
    state.endedOn = undefined;
    log(ctx, 'edge.revive', { kind: 'edge', id: edge.id }, before, { status: 'current' }, eventIds);
    revivedBy.set(edge.id, key);
    outcomes.push({
      date: ctx.date,
      round: ctx.round,
      where: 'revive_edge',
      index,
      code: 'edge_revived',
      id: edge.id,
      summary: describeEdge(ctx, edge),
    });
  });

  return { outcomes, refusals, retro };
}

/* ---------------------------------------------------------------- resolution */

type RefResolution =
  | { ok: true; entity: EntityNode }
  | { ok: false; code: RefusalCode; message: string };

/**
 * A reference is an entity id or an entity caption. Events and unknown strings are
 * refused: nothing is created implicitly from an edge.
 */
function resolveEntityRef(ctx: ApplyContext, raw: string): RefResolution {
  const value = (raw ?? '').trim();
  if (!value) {
    return { ok: false, code: 'unknown_entity_reference', message: 'an edge endpoint is empty' };
  }
  if (ctx.store.events.has(value)) {
    return {
      ok: false,
      code: 'event_endpoint_not_allowed',
      message:
        `${value} is an event. Event→entity edges are compiler-owned: attribute the mutation to the event with ` +
        '"event_ids" and reference only entities as endpoints.',
    };
  }
  const entity = ctx.store.entities.get(value);
  if (entity) return { ok: true, entity };
  if (/^(ent|ev|edg)_/.test(value)) {
    return {
      ok: false,
      code: 'unknown_entity_reference',
      message: `${value} is not a known entity id. Only ids from the catalog exist; do not invent ids.`,
    };
  }
  const byCaption = ctx.store.findEntityByCaption(value);
  if (byCaption) return { ok: true, entity: byCaption };
  return {
    ok: false,
    code: 'unknown_entity_reference',
    message:
      `there is no entity "${value}". Create it in "entities" (with a description) in this same batch, ` +
      `or reference it by a catalog id. Close captions: ${similarCaptions(ctx.store, normalizeCaption(value))}`,
  };
}

function similarCaptions(store: GraphStore, wanted: string): string {
  const tokens = wanted.split(' ').filter((token) => token.length > 2);
  const matches: string[] = [];
  for (const entity of store.entities.values()) {
    const normalized = normalizeCaption(entity.caption);
    if (
      normalized === wanted ||
      normalized.includes(wanted) ||
      wanted.includes(normalized) ||
      tokens.some((token) => normalized.includes(token))
    ) {
      matches.push(`${entity.id} "${entity.caption}"`);
      if (matches.length >= 5) break;
    }
  }
  return matches.length > 0 ? matches.join(', ') : 'none';
}

function findEntityByCaptionExcluding(
  store: GraphStore,
  caption: string,
  excludeId: string,
): EntityNode | undefined {
  const wanted = normalizeCaption(caption);
  for (const entity of store.entities.values()) {
    if (entity.id === excludeId) continue;
    if (normalizeCaption(entity.caption) === wanted) return entity;
  }
  return undefined;
}

/**
 * Edge identity = direction kind + normalized caption:
 *   directional   (from, to, caption)
 *   bidirectional (unordered pair, caption)
 * The caption is mutable through an explicit id; direction and mutuality are not.
 */
function findEdgeByKey(
  store: GraphStore,
  from: string,
  to: string,
  caption: string,
  bidirectional: boolean,
  excludeId?: string,
): EdgeNode | undefined {
  const wanted = normalizeCaption(caption);
  for (const edge of store.edges.values()) {
    if (edge.caption === 'builds') continue;
    if (excludeId && edge.id === excludeId) continue;
    if (normalizeCaption(edge.caption) !== wanted) continue;
    if (edge.bidirectional && bidirectional) {
      if ((edge.from === from && edge.to === to) || (edge.from === to && edge.to === from)) return edge;
    } else if (!edge.bidirectional && !bidirectional && edge.from === from && edge.to === to) {
      return edge;
    }
  }
  return undefined;
}

/* -------------------------------------------------------------------- writing */

function createEntity(
  ctx: ApplyContext,
  caption: string,
  description: string,
  eventIds: string[],
): EntityNode {
  let id = `ent_${slugify(caption)}`;
  let suffix = 2;
  while (ctx.store.entities.has(id) || ctx.store.events.has(id)) {
    id = `ent_${slugify(caption)}-${suffix++}`;
  }
  const node: EntityNode = { type: 'entity', id, caption, description };
  ctx.store.entities.set(id, node);
  log(ctx, 'entity.create', { kind: 'entity', id }, null, { caption, description }, eventIds);
  return node;
}

type Marker = { expectation?: 'durable' | 'temporary'; expiry?: string };

/**
 * The expectation marker and its expiry. Called for every edge mutation so the
 * "temporary needs a date" and "no date without a marker" rules hold in one place.
 */
function resolveMarker(
  current: EdgeNode | undefined,
  mutation: { expectation?: 'durable' | 'temporary' | null; expiry?: string | null },
): { ok: true; expectation?: 'durable' | 'temporary'; expiry?: string } | {
  ok: false;
  code: RefusalCode;
  message: string;
} {
  const stated = mutation.expectation ?? undefined;
  const statedExpiry = mutation.expiry === undefined || mutation.expiry === null
    ? undefined
    : tidy(mutation.expiry);
  const expectation = stated ?? current?.expectation;
  const expiry = stated ? statedExpiry : statedExpiry ?? current?.expiry;

  if (expiry && !isValidDate(expiry)) {
    return {
      ok: false,
      code: 'invalid_expiry',
      message: `expiry "${expiry}" is not a date. Use YYYY-MM-DD.`,
    };
  }
  if (expectation === 'temporary' && !expiry) {
    return {
      ok: false,
      code: 'temporary_without_expiry',
      message:
        'a temporary claim needs an expiry date (YYYY-MM-DD): until when does the journal expect it to hold? ' +
        'If nothing says, leave "expectation" out instead of guessing.',
    };
  }
  if (expectation !== 'temporary' && expiry) {
    return {
      ok: false,
      code: 'expiry_without_expectation',
      message: `an expiry only belongs to a temporary claim; drop "expiry" or set "expectation": "temporary".`,
    };
  }
  return { ok: true, expectation, expiry: expectation === 'temporary' ? expiry : undefined };
}

/** Edge state for an edge, created on first use so new edges start current and empty. */
function stateOf(ctx: ApplyContext, edgeId: string): EdgeState {
  let state = ctx.edges.get(edgeId);
  if (!state) {
    state = emptyEdgeState();
    ctx.edges.set(edgeId, state);
  }
  return state;
}

/** Adds one event per (edge, event) pair. Returns how many were new. */
function assertEdge(ctx: ApplyContext, edge: EdgeNode, eventIds: string[]): number {
  let touched = ctx.touched.get(edge.id);
  if (!touched) {
    touched = new Set<string>();
    ctx.touched.set(edge.id, touched);
  }
  const state = stateOf(ctx, edge.id);
  let gained = 0;
  for (const eventId of eventIds) {
    if (touched.has(eventId)) continue;
    touched.add(eventId);
    state.evidence.add(eventId);
    gained++;
  }
  return gained;
}

function createEdge(
  ctx: ApplyContext,
  from: string,
  to: string,
  caption: string,
  bidirectional: boolean,
  marker: Marker,
  eventIds: string[],
): EdgeNode {
  const base = bidirectional ? `edg_${[from, to].sort().join('--')}--bi` : `edg_${from}--${to}`;
  let id = base;
  let suffix = 2;
  while (ctx.store.edges.has(id)) id = `${base}-${suffix++}`;
  const node: EdgeNode = { type: 'edge', id, from, to, caption, bidirectional };
  if (marker.expectation) node.expectation = marker.expectation;
  if (marker.expiry) node.expiry = marker.expiry;
  ctx.store.edges.set(id, node);
  assertEdge(ctx, node, eventIds);
  log(ctx, 'edge.create', { kind: 'edge', id }, null, {
    from,
    to,
    caption,
    bidirectional,
    ...(marker.expectation ? { expectation: marker.expectation } : {}),
    ...(marker.expiry ? { expiry: marker.expiry } : {}),
  }, eventIds);
  return node;
}

/**
 * A caption never repeats the caption of one of its endpoints: the endpoints supply
 * subject and object. The author ("Me") is exempt — "me" is an ordinary word in prose.
 * Short captions are exempt too, because they collide with ordinary words.
 */
function namesEndpoint(caption: string, entity: EntityNode): EntityNode | null {
  if (entity.id === 'ent_me') return null;
  const wanted = normalizeCaption(entity.caption);
  if (wanted.length < 3) return null;
  const words = ` ${normalizeCaption(caption)} `;
  return words.includes(` ${wanted} `) ? entity : null;
}

function describeEdge(ctx: ApplyContext, edge: EdgeNode): string {
  const name = (id: string): string => ctx.store.entities.get(id)?.caption ?? id;
  const arrow = edge.bidirectional ? '<->' : '->';
  return `${edge.id} ${name(edge.from)} --${edge.caption}--${arrow} ${name(edge.to)}`;
}

function describeDayEvents(ctx: ApplyContext): string {
  if (ctx.dayEventIds.length === 0) return '(none)';
  return ctx.dayEventIds
    .map((id) => `${id}: ${ctx.store.events.get(id)?.description ?? '?'}`)
    .join(' | ');
}

function log(
  ctx: ApplyContext,
  op: string,
  target: ChangelogEntry['target'],
  before: Record<string, unknown> | null,
  after: Record<string, unknown> | null,
  eventIds: string[],
  reason?: string,
): void {
  const entry: ChangelogEntry = {
    v: 2,
    seq: ctx.changelog.length + 1,
    at: ctx.now(),
    round: ctx.round,
    op,
    target,
    before,
    after,
    event_ids: eventIds,
  };
  if (reason) entry.reason = reason;
  ctx.changelog.push(entry);
}

function cloneContext(ctx: ApplyContext): ApplyContext {
  return {
    ...ctx,
    store: ctx.store.clone(),
    changelog: ctx.changelog.map((entry) => ({
      ...entry,
      event_ids: [...entry.event_ids],
    })),
    touched: new Map([...ctx.touched].map(([id, set]) => [id, new Set(set)])),
    edges: new Map(
      [...ctx.edges].map(([id, state]) => [
        id,
        { ...state, evidence: new Set(state.evidence) },
      ]),
    ),
  };
}

/** Collapse whitespace only — never shorten. */
function tidy(value: string): string {
  return (value ?? '').replace(/\s+/g, ' ').trim();
}

const CAPTION_CHAR = /[\p{L}\p{N} '’()-]/u;

/**
 * Captions are words, not notation. Allowed: Unicode letters/digits, spaces,
 * apostrophes and single internal hyphens; entity captions may also carry one
 * balanced parenthesised disambiguation group ("Birds (Movie)"). Everything
 * else (arrows, dash runs, pipes, quotes, brackets, commas, slashes, emoji) is refused.
 */
function captionProblem(caption: string, kind: 'entity' | 'edge'): string | null {
  const bad = [...new Set([...caption].filter((char) => !CAPTION_CHAR.test(char)))];
  if (bad.length > 0) {
    return (
      `contains characters a caption may not contain: ${bad.map((char) => JSON.stringify(char)).join(', ')}. ` +
      `Allowed: letters, digits, spaces, apostrophes${kind === 'entity' ? ', single internal hyphens and one balanced parenthesised group' : ' and single internal hyphens'}`
    );
  }
  if (kind === 'edge' && /[()]/.test(caption)) {
    return 'uses parentheses, which are only allowed in entity captions for disambiguation';
  }
  if (/^-|-\s|\s-|--|-$/.test(caption)) {
    return 'uses a hyphen as a leading, trailing, spaced or doubled character; a hyphen may only join two words, as in "self-reflection"';
  }
  if (kind === 'entity' && /[()]/.test(caption) && !/^[^()]*\([^()]+\)[^()]*$/.test(caption)) {
    return 'must use parentheses as one balanced non-empty group, as in "Birds (Movie)"';
  }
  if (!/[\p{L}\p{N}]/u.test(caption)) {
    return 'needs at least one letter or digit';
  }
  return null;
}
