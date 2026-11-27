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

export type EdgeNode = {
  type: 'edge';
  id: string;
  from: string;
  to: string;
  caption: string;
  bidirectional: boolean;
  retired: boolean;
  retired_by?: string;
  /** How many journal events have asserted or touched this relationship. */
  weight?: number;
  /** Event that touched it last; used for recency sorting. */
  last_event_id?: string;
};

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
    counts?: { events: number; entities: number; edges: number; retired_edges: number };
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
