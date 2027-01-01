/** The output folder of a compilation. Nothing else reads or writes its files. */

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Change } from '../graph/changes.ts';
import { eventEdgeKey } from '../graph/types.ts';
import type { Edge, EntityNode, EventEdge, EventNode, Graph } from '../graph/types.ts';
import type { CompileReport } from './report.ts';

/** Raised with every change to the files that an older reader or writer does not understand. */
const FORMAT = 3;

export type Entry = { date: string; path: string; content: string };

export type Output = {
  graph: Graph;
  log: Change[];
  entries: Entry[];
  report: CompileReport;
};

type GraphRecord =
  | ({ type: 'event' } & EventNode)
  | ({ type: 'entity' } & EntityNode)
  | ({ type: 'edge' } & Edge)
  | ({ type: 'event_edge' } & EventEdge);

export async function writeOutput(dir: string, { graph, log, entries, report }: Output): Promise<void> {
  await mkdir(dir, { recursive: true });
  await Promise.all([
    writeFile(join(dir, 'graph.jsonl'), lines([{ format: FORMAT }, ...recordsOf(graph)])),
    writeFile(join(dir, 'changelog.jsonl'), lines(log)),
    writeFile(join(dir, 'entries.json'), JSON.stringify(entries, null, 2)),
    writeFile(join(dir, 'compile-report.json'), JSON.stringify(report, null, 2)),
  ]);
}

export async function readOutput(dir: string): Promise<Output> {
  const read = async (name: string): Promise<string> => {
    try {
      return await readFile(join(dir, name), 'utf8');
    } catch {
      throw new Error(`there is no ${name} in ${dir}: compile a journal into it first`);
    }
  };
  const [header, ...records] = parseLines(await read('graph.jsonl'));
  if ((header as { format?: unknown } | undefined)?.format !== FORMAT) {
    throw new Error(`${dir} was compiled by an older version, compile the journal again`);
  }
  return {
    graph: graphOf(records as GraphRecord[]),
    log: parseLines(await read('changelog.jsonl')) as Change[],
    entries: JSON.parse(await read('entries.json')) as Entry[],
    report: JSON.parse(await read('compile-report.json')) as CompileReport,
  };
}

function recordsOf(graph: Graph): GraphRecord[] {
  return [
    ...[...graph.events.values()].map((event) => ({ type: 'event' as const, ...event })),
    ...[...graph.entities.values()].map((entity) => ({ type: 'entity' as const, ...entity })),
    ...[...graph.edges.values()].map((edge) => ({ type: 'edge' as const, ...edge })),
    ...[...graph.eventEdges.values()].map((edge) => ({ type: 'event_edge' as const, ...edge })),
  ];
}

function graphOf(records: GraphRecord[]): Graph {
  const graph: Graph = { events: new Map(), entities: new Map(), edges: new Map(), eventEdges: new Map() };
  for (const record of records) {
    if (record.type === 'event') {
      const { type: _type, ...event } = record;
      graph.events.set(event.id, event);
    } else if (record.type === 'entity') {
      const { type: _type, ...entity } = record;
      graph.entities.set(entity.id, entity);
    } else if (record.type === 'edge') {
      const { type: _type, ...edge } = record;
      graph.edges.set(edge.id, edge);
    } else {
      graph.eventEdges.set(eventEdgeKey(record.from, record.to), { from: record.from, to: record.to });
    }
  }
  return graph;
}

function lines(items: unknown[]): string {
  return items.map((item) => `${JSON.stringify(item)}\n`).join('');
}

function parseLines(text: string): unknown[] {
  return text.split('\n').filter((line) => line.trim()).map((line) => JSON.parse(line) as unknown);
}
