/**
 * Derived edge state. SPEC: ../../specs/journal-graph.md → Graph model, Display states.
 *
 * The graph stores a claim (caption, endpoints, expectation, expiry); the log stores evidence.
 * Status, weight, recency and display state are folded from the log here and nowhere else, so
 * the compiler, the report and the UI cannot disagree about what an edge's numbers mean.
 */

import type { EdgeNode } from './graph.ts';

/** The slice of a log entry this fold needs; the compiler writes more. */
export type LogEntryLike = {
  op: string;
  target: { kind: string; id: string };
  event_ids?: readonly string[];
};

export type EdgeStatus = 'current' | 'ended';

export type DisplayState = 'durable' | 'temporary' | 'expired' | 'ended' | 'unmarked';

export type EdgeState = {
  status: EdgeStatus;
  /** Event that ended it, while ended. */
  endedBy?: string;
  endedOn?: string;
  /** Every event that asserted the claim. Its size is the weight. */
  evidence: Set<string>;
};

/** Ops that assert the claim. `edge.reinforce` and `edge.retire` are v1 names, still read. */
const ASSERT_OPS = new Set(['edge.create', 'edge.assert', 'edge.reinforce', 'edge.revive']);
const END_OPS = new Set(['edge.retire', 'edge.end']);

export function emptyEdgeState(): EdgeState {
  return { status: 'current', evidence: new Set() };
}

export function foldEdgeStates(
  changelog: readonly LogEntryLike[],
  datestampOf: (eventId: string) => string | undefined = () => undefined,
): Map<string, EdgeState> {
  const states = new Map<string, EdgeState>();
  for (const entry of changelog) {
    if (entry.target.kind !== 'edge') continue;
    const state = states.get(entry.target.id) ?? emptyEdgeState();
    if (ASSERT_OPS.has(entry.op)) {
      for (const eventId of entry.event_ids ?? []) state.evidence.add(eventId);
      if (entry.op === 'edge.revive') {
        state.status = 'current';
        state.endedBy = undefined;
        state.endedOn = undefined;
      }
    }
    if (END_OPS.has(entry.op)) {
      state.status = 'ended';
      state.endedBy = entry.event_ids?.at(-1);
      state.endedOn = state.endedBy ? datestampOf(state.endedBy) : undefined;
    }
    states.set(entry.target.id, state);
  }
  return states;
}

/** One edge with its derived numbers attached. The stored record never carries them. */
export type EdgeView = EdgeNode & {
  status: EdgeStatus;
  endedBy?: string;
  endedOn?: string;
  weight: number;
  recency?: string;
  lastEventId?: string;
  displayState: DisplayState;
};

export function viewEdge(
  edge: EdgeNode,
  state: EdgeState | undefined,
  datestampOf: (eventId: string) => string | undefined,
  today: string,
): EdgeView {
  const evidence = state?.evidence ?? new Set<string>();
  let recency: string | undefined;
  let lastEventId: string | undefined;
  for (const eventId of evidence) {
    const datestamp = datestampOf(eventId);
    if (datestamp && (!recency || datestamp > recency)) {
      recency = datestamp;
      lastEventId = eventId;
    }
  }
  const status: EdgeStatus = state?.status ?? 'current';
  return {
    ...edge,
    status,
    endedBy: state?.endedBy,
    endedOn: state?.endedOn,
    weight: evidence.size,
    recency,
    lastEventId,
    displayState: displayState(edge, { status, evidence, endedOn: state?.endedOn }, today),
  };
}

export function viewEdges(
  edges: Iterable<EdgeNode>,
  changelog: readonly LogEntryLike[],
  datestampOf: (eventId: string) => string | undefined,
  today: string,
): EdgeView[] {
  const states = foldEdgeStates(changelog, datestampOf);
  return [...edges].map((edge) => viewEdge(edge, states.get(edge.id), datestampOf, today));
}

/**
 * The five states a reader sees. An opinion (`past expiry`) is never stored and never turned
 * into a status: only an event ends an edge.
 */
export function displayState(edge: EdgeNode, state: EdgeState, today: string): DisplayState {
  if (state.status === 'ended') return 'ended';
  if (edge.expectation === 'durable') return 'durable';
  if (edge.expectation === 'temporary') {
    return edge.expiry && edge.expiry < today ? 'expired' : 'temporary';
  }
  return 'unmarked';
}
