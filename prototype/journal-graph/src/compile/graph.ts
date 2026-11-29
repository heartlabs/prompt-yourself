import { normalizeCaption } from './ids.ts';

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
  /**
   * How long the claim is expected to hold. Absent when no expectation is declared.
   * `temporary` always carries an expiry; status is never stored here.
   */
  expectation?: 'durable' | 'temporary';
  /** Date after which a `temporary` claim is labelled as probably untrue. */
  expiry?: string;
};

export type GraphRecord = EventNode | EntityNode | EdgeNode;

export class GraphStore {
  events = new Map<string, EventNode>();
  entities = new Map<string, EntityNode>();
  edges = new Map<string, EdgeNode>();
  nextSeq = 1;

  addEvent(datestamp: string, description: string): EventNode {
    const prefix = `ev_${datestamp}_`;
    let index = 1;
    for (const id of this.events.keys()) {
      if (id.startsWith(prefix)) index++;
    }
    let id = `${prefix}${String(index).padStart(2, '0')}`;
    while (this.events.has(id)) {
      index++;
      id = `${prefix}${String(index).padStart(2, '0')}`;
    }
    const node: EventNode = {
      type: 'event',
      id,
      datestamp,
      description,
      seq: this.nextSeq++,
    };
    this.events.set(id, node);
    return node;
  }

  findEntityByCaption(caption: string): EntityNode | undefined {
    const wanted = normalizeCaption(caption);
    for (const entity of this.entities.values()) {
      if (normalizeCaption(entity.caption) === wanted) return entity;
    }
    return undefined;
  }

  resolveId(id: string): GraphRecord | undefined {
    return this.events.get(id) ?? this.entities.get(id) ?? this.edges.get(id);
  }

  /** Independent copy, used to classify a mutation batch without touching the real graph. */
  clone(): GraphStore {
    const copy = new GraphStore();
    copy.nextSeq = this.nextSeq;
    for (const [id, node] of this.events) copy.events.set(id, { ...node });
    for (const [id, node] of this.entities) copy.entities.set(id, { ...node });
    for (const [id, node] of this.edges) copy.edges.set(id, { ...node });
    return copy;
  }

  toJSONL(): string {
    const lines: string[] = [];
    const events = [...this.events.values()].sort((a, b) => a.seq - b.seq);
    for (const event of events) lines.push(JSON.stringify(event));
    for (const entity of this.entities.values()) lines.push(JSON.stringify(entity));
    for (const edge of this.edges.values()) lines.push(JSON.stringify(edge));
    return lines.join('\n') + (lines.length ? '\n' : '');
  }

  static fromJSONL(text: string): GraphStore {
    const store = new GraphStore();
    for (const line of text.split('\n')) {
      if (!line.trim()) continue;
      const record = JSON.parse(line) as GraphRecord;
      if (record.type === 'event') {
        store.events.set(record.id, record);
        store.nextSeq = Math.max(store.nextSeq, record.seq + 1);
      } else if (record.type === 'entity') {
        store.entities.set(record.id, record);
      } else {
        const edge = record as EdgeNode & {
          retired?: unknown;
          retired_by?: unknown;
          weight?: unknown;
          last_event_id?: unknown;
        };
        // Legacy artifacts stored status and counts on the edge; they are derived now.
        delete edge.retired;
        delete edge.retired_by;
        delete edge.weight;
        delete edge.last_event_id;
        store.edges.set(record.id, edge);
      }
    }
    return store;
  }
}

