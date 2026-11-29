export type EventNode = {
  type: 'event';
  id: string;
  datestamp: string;
  description: string;
  seq: number;
};

export type EntityNode = {
  type: 'entity';
  id: string;
  caption: string;
  description: string;
};

/**
 * An edge as the browser shows it. Only `caption`, `endpoints`, `expectation` and `expiry`
 * are stored in `graph.jsonl`; everything below the dashes is derived from the changelog
 * at load, exactly as the compiler derives it.
 */
export type EdgeNode = {
  type: 'edge';
  id: string;
  from: string;
  to: string;
  caption: string;
  bidirectional: boolean;
  expectation?: 'durable' | 'temporary';
  expiry?: string;
  status: 'current' | 'ended';
  endedBy?: string;
  endedOn?: string;
  /** Size of the evidence set. */
  weight: number;
  recency?: string;
  lastEventId?: string;
  displayState: DisplayState;
  /** Convenience mirror of `status === 'ended'`. */
  retired: boolean;
};

export type DisplayState = 'durable' | 'temporary' | 'expired' | 'ended' | 'unmarked';

/** One glyph per state, so a graph can be scanned without reading words. */
export function stateGlyph(state: DisplayState): string {
  switch (state) {
    case 'durable':
      return '●';
    case 'temporary':
      return '◐';
    case 'expired':
      return '○';
    case 'ended':
      return '✕';
    default:
      return '';
  }
}

/** Priority used to order relations: how much can be trusted first. */
export const STATE_ORDER: Record<DisplayState, number> = {
  durable: 0,
  temporary: 1,
  expired: 2,
  ended: 3,
  unmarked: 4,
};

/**
 * The words a compact list shows. A durable claim needs none: the dot and the colour
 * say it, and the word only costs space. Dates stay — they carry information.
 */
export function stateMeta(edge: EdgeNode): string {
  switch (edge.displayState) {
    case 'temporary':
      return edge.expiry ? `temporary until ${edge.expiry}` : 'temporary';
    case 'expired':
      return 'past expiry';
    case 'ended':
      return edge.endedOn ? `ended ${edge.endedOn}` : 'ended';
    default:
      return '';
  }
}

/** What a reader sees for an edge. Derived at load, never stored. */
export function displayLabel(edge: EdgeNode): string {
  switch (edge.displayState) {
    case 'ended':
      return edge.endedOn ? `ended ${edge.endedOn}` : 'ended';
    case 'temporary':
      return edge.expiry ? `temporary until ${edge.expiry}` : 'temporary';
    case 'expired':
      return 'past expiry';
    case 'durable':
      return 'durable';
    default:
      return '';
  }
}

export type GraphRecord = EventNode | EntityNode | EdgeNode;
export type NodeRecord = EventNode | EntityNode;

export type Entry = { date: string; path: string; content: string };

export type ChangelogEntry = {
  seq: number;
  at: string;
  round?: number;
  op: string;
  target: { kind: 'event' | 'entity' | 'edge'; id: string };
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  event_ids: string[];
  reason?: string;
};

export type Refusal = {
  date: string;
  round: number;
  where: 'entity' | 'edge' | 'retire_edge';
  index: number;
  code: string;
  message: string;
};

export type DayReport = {
  date: string;
  path: string;
  events: number;
  repair_rounds: number;
  outcomes: Record<string, number>;
  builds_edges: number;
};

export type Payload = {
  records: GraphRecord[];
  entries: Entry[];
  changelog: ChangelogEntry[];
  report: {
    entries_compiled?: number;
    counts?: { events: number; entities: number; edges: number; ended_edges: number; revived_edges: number };
    duration_ms?: number;
    model?: string;
    refusals?: Refusal[];
    unresolved?: Refusal[];
    days?: DayReport[];
  } | null;
  strategy: string;
};

export function isEvent(record: GraphRecord): record is EventNode {
  return record.type === 'event';
}

export function isEntity(record: GraphRecord): record is EntityNode {
  return record.type === 'entity';
}

export function isEdge(record: GraphRecord): record is EdgeNode {
  return record.type === 'edge';
}

export function label(node: NodeRecord): string {
  return isEvent(node) ? node.description : node.caption;
}

export function nodeDate(node: NodeRecord): string {
  return isEvent(node) ? node.datestamp : '';
}
