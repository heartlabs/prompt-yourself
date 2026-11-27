import type { EdgeNode, EntityNode, EventNode, GraphStore } from './graph.ts';
import type { Mutations } from './model.ts';
import { normalizeCaption, slugify } from './ids.ts';

export type ChangelogEntry = {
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
  | 'retire_assert_conflict'
  | 'caption_conflict'
  | 'identity_change'
  | 'self_edge'
  | 'edge_already_retired'
  | 'compiler_owned_edge'
  | 'batch_conflict'
  | 'entity_unchanged'
  | 'edge_unchanged';

export type OutcomeCode =
  | 'entity_created'
  | 'entity_updated'
  | 'edge_created'
  | 'edge_reinforced'
  | 'edge_updated'
  | 'edge_revived'
  | 'edge_retired';

export type MutationSlot = 'entity' | 'edge' | 'retire_edge';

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
      retired: false,
      weight: 1,
      last_event_id: eventId,
    };
    ctx.store.edges.set(id, edge);
    log(ctx, 'edge.create', { kind: 'edge', id }, null, {
      from: eventId,
      to: entityId,
      caption: 'builds',
      weight: 1,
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
  /** edge id -> key of the edge mutation that asserted (created/reinforced) it. */
  const assertedBy = new Map<string, string>();
  /** edge id -> key of the retire mutation that retired it in this batch. */
  const retiredBy = new Map<string, string>();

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
        'retire_assert_conflict',
        'the same relationship is retired by another mutation in this batch; resolve it in one step instead',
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
            `Retire ${edge.id} and create the new relationship.`,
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

      const conflictKey = retiredBy.get(edge.id);
      if (conflictKey) {
        refuse(
          'edge',
          index,
          'retire_assert_conflict',
          `${edge.id} is retired by another mutation in this batch; a batch cannot both end and restate the same relationship`,
        );
        retro.push(conflictKey, key);
        return;
      }

      const rename = normalizeCaption(caption) !== normalizeCaption(edge.caption);
      if (rename) {
        const clash = findEdgeByKey(ctx.store, from.entity.id, to.entity.id, caption, bidirectional, edge.id);
        if (clash) {
          refuse(
            'edge',
            index,
            'caption_conflict',
            `${clash.id} already carries the caption "${clash.caption}" between these entities; ` +
              `several relationships between the same pair need different captions`,
          );
          return;
        }
      }

      const beforeWeight = edge.weight ?? 1;
      const gained = touchEdge(ctx, edge, eventIds);

      if (!edge.retired && !rename && gained === 0) {
        refuse(
          'edge',
          index,
          'edge_unchanged',
          `${describeEdge(ctx, edge)} was already touched by ${eventIds.join(', ')} today and nothing else changes. ` +
            'Do not restate a relationship for an event that already counted; only include it when a different event of this day touches it.',
        );
        return;
      }

      edgeTargets.set(edge.id, key);
      assertedBy.set(edge.id, key);

      if (edge.retired) {
        edge.retired = false;
        delete edge.retired_by;
        log(
          ctx,
          'edge.revive',
          { kind: 'edge', id: edge.id },
          { retired: true, weight: beforeWeight },
          { retired: false, weight: edge.weight },
          eventIds,
        );
        if (rename) {
          log(
            ctx,
            'edge.update_caption',
            { kind: 'edge', id: edge.id },
            { caption: edge.caption },
            { caption },
            eventIds,
          );
          edge.caption = caption;
        }
        outcomes.push({
          date: ctx.date,
          round: ctx.round,
          where: 'edge',
          index,
          code: 'edge_revived',
          id: edge.id,
          summary: `${describeEdge(ctx, edge)} (w${edge.weight})`,
        });
        return;
      }

      if (rename) {
        const before = { caption: edge.caption, weight: beforeWeight };
        edge.caption = caption;
        log(
          ctx,
          'edge.update_caption',
          { kind: 'edge', id: edge.id },
          before,
          { caption, weight: edge.weight },
          eventIds,
        );
        outcomes.push({
          date: ctx.date,
          round: ctx.round,
          where: 'edge',
          index,
          code: 'edge_updated',
          id: edge.id,
          summary: `${describeEdge(ctx, edge)} (w${edge.weight})`,
        });
        return;
      }

      log(
        ctx,
        'edge.reinforce',
        { kind: 'edge', id: edge.id },
        { weight: beforeWeight },
        { weight: edge.weight },
        eventIds,
      );
      outcomes.push({
        date: ctx.date,
        round: ctx.round,
        where: 'edge',
        index,
        code: 'edge_reinforced',
        id: edge.id,
        summary: `${describeEdge(ctx, edge)} (w${edge.weight})`,
      });
      return;
    }

    const node = createEdge(ctx, from.entity.id, to.entity.id, caption, bidirectional, eventIds);
    edgeTargets.set(node.id, key);
    assertedBy.set(node.id, key);
    outcomes.push({
      date: ctx.date,
      round: ctx.round,
      where: 'edge',
      index,
      code: 'edge_created',
      id: node.id,
      summary: `${describeEdge(ctx, node)} (w${node.weight})`,
    });
  });

  /* ------------------------------------------------------------ retire_edges */

  mutations.retire_edges.forEach((mutation, index) => {
    const key = `retire_edge:${index}`;
    if (excluded.has(key)) {
      refuse(
        'retire_edge',
        index,
        'retire_assert_conflict',
        'the same relationship is restated by another mutation in this batch; resolve it in one step instead',
      );
      return;
    }

    const eventIds = eventIdsOf('retire_edge', index, mutation.event_ids);
    if (!eventIds) return;

    const rawId = mutation.id?.trim();
    const edge = rawId ? ctx.store.edges.get(rawId) : undefined;
    if (!edge) {
      refuse(
        'retire_edge',
        index,
        'unknown_edge_id',
        `no edge ${rawId || '(empty id)'}. Retire by the id shown in the catalog; captions do not identify an edge.`,
      );
      return;
    }
    if (edge.caption === 'builds') {
      refuse(
        'retire_edge',
        index,
        'compiler_owned_edge',
        `${edge.id} is a compiler-owned event edge; it cannot be retired`,
      );
      return;
    }
    if (retiredBy.has(edge.id)) {
      refuse(
        'retire_edge',
        index,
        'batch_conflict',
        `${edge.id} is already retired by mutation ${retiredBy.get(edge.id)} in this batch`,
      );
      return;
    }
    const conflictKey = assertedBy.get(edge.id);
    if (conflictKey) {
      refuse(
        'retire_edge',
        index,
        'retire_assert_conflict',
        `${edge.id} is asserted by another mutation in this batch; a batch cannot both restate and end the same relationship`,
      );
      retro.push(conflictKey, key);
      return;
    }
    if (edge.retired) {
      refuse(
        'retire_edge',
        index,
        'edge_already_retired',
        `${edge.id} is already retired (by ${edge.retired_by ?? 'an earlier event'}); nothing to end`,
      );
      return;
    }

    const beforeWeight = edge.weight ?? 1;
    edge.retired = true;
    edge.retired_by = eventIds.at(-1);
    touchEdge(ctx, edge, eventIds);
    log(
      ctx,
      'edge.retire',
      { kind: 'edge', id: edge.id },
      { retired: false, weight: beforeWeight },
      { retired: true, retired_by: edge.retired_by, weight: edge.weight },
      eventIds,
      mutation.reason,
    );
    retiredBy.set(edge.id, key);
    outcomes.push({
      date: ctx.date,
      round: ctx.round,
      where: 'retire_edge',
      index,
      code: 'edge_retired',
      id: edge.id,
      summary: `${describeEdge(ctx, edge)} (w${edge.weight})`,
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

function createEdge(
  ctx: ApplyContext,
  from: string,
  to: string,
  caption: string,
  bidirectional: boolean,
  eventIds: string[],
): EdgeNode {
  const base = bidirectional ? `edg_${[from, to].sort().join('--')}--bi` : `edg_${from}--${to}`;
  let id = base;
  let suffix = 2;
  while (ctx.store.edges.has(id)) id = `${base}-${suffix++}`;
  const node: EdgeNode = {
    type: 'edge',
    id,
    from,
    to,
    caption,
    bidirectional,
    retired: false,
    weight: 1,
    last_event_id: eventIds.at(-1),
  };
  ctx.store.edges.set(id, node);
  touchEdge(ctx, node, eventIds, { counted: true });
  log(ctx, 'edge.create', { kind: 'edge', id }, null, {
    from,
    to,
    caption,
    bidirectional,
    weight: 1,
  }, eventIds);
  return node;
}

/** Counts one touch per (edge, event) pair inside a day, across repair rounds. */
function touchEdge(
  ctx: ApplyContext,
  edge: EdgeNode,
  eventIds: string[],
  options: { counted?: boolean } = {},
): number {
  let touched = ctx.touched.get(edge.id);
  if (!touched) {
    touched = new Set<string>();
    ctx.touched.set(edge.id, touched);
  }
  let gained = 0;
  for (const eventId of eventIds) {
    if (touched.has(eventId)) continue;
    touched.add(eventId);
    if (options.counted) continue;
    edge.weight = (edge.weight ?? 1) + 1;
    edge.last_event_id = eventId;
    gained++;
  }
  return gained;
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
