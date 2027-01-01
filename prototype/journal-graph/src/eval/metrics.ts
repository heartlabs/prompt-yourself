/** Measures of the quality of a compiled graph, to compare two runs. */

import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Output } from '../compile/output.ts';
import { readOutput } from '../compile/output.ts';
import { normalizeCaption } from '../graph/captions.ts';
import type { Change } from '../graph/changes.ts';
import { deriveEdges, DISPLAY_STATES } from '../graph/derive.ts';
import type { DisplayState } from '../graph/derive.ts';
import type { EntityNode, Expectation, Graph } from '../graph/types.ts';

export type Metrics = {
  dir: string;
  entries: number;
  counts: {
    events: number;
    entities: number;
    /** Current edges between entities. */
    current_edges: number;
    ended_edges: number;
    event_edges: number;
  };
  entities_per_entry: number;
  /** Entities with the same normalised caption. */
  duplicates: { groups: number; surplus: number; examples: string[][] };
  split_candidates: { count: number; examples: { a: string; b: string; shared_events: number; similarity: number }[] };
  /** Captions created again under another id. */
  resurrections: { count: number; examples: { caption: string; first: string; again: string }[] };
  update_create_ratio: number | null;
  /** Of the current edges. */
  weights: { mean: number; max: number; share_w1: number };
  /** Edges between entities, ended ones included. */
  display_states: Record<DisplayState, number>;
  /** What the edges were created with, whatever happened to them later. */
  created_with: Record<Expectation['kind'] | 'none', number>;
  revivals: number;
  further_rounds: { total: number; max: number; entries: number };
  events_with_edge: { count: number; share: number };
  degree: { median: number; max: number };
  refusals: Record<string, number>;
  llm: { calls: number; cached: number; prompt_tokens: number; completion_tokens: number };
  duration_ms: number;
};

export async function computeMetrics(dir: string): Promise<Metrics> {
  return measure(dir, await readOutput(dir));
}

export function measure(dir: string, { graph, log, report }: Output): Metrics {
  const edges = [...deriveEdges(graph, log).values()];
  const current = edges.filter((edge) => !edge.ended);
  const entities = [...graph.entities.values()];
  const events = graph.events.size;
  const entries = report.entries.length;

  const eventsOf = new Map<string, Set<string>>();
  const eventsWithEdge = new Set<string>();
  const degree = new Map<string, number>();
  const count = (id: string): void => void degree.set(id, (degree.get(id) ?? 0) + 1);
  for (const { from, to } of graph.eventEdges.values()) {
    eventsOf.set(to, (eventsOf.get(to) ?? new Set()).add(from));
    eventsWithEdge.add(from);
    count(to);
  }
  for (const { from, to } of current) {
    count(from);
    count(to);
  }

  const refusals: Record<string, number> = {};
  for (const { code } of report.refusals) refusals[code] = (refusals[code] ?? 0) + 1;
  const rounds = report.entries.map((entry) => entry.further_rounds);
  const changes = (op: Change['op']): number => log.filter((change) => change.op === op).length;
  const displayStates = Object.fromEntries(DISPLAY_STATES.map((state) => [state, 0])) as Metrics['display_states'];
  for (const { displayState } of edges) displayStates[displayState]++;
  const createdWith: Metrics['created_with'] = { durable: 0, temporary: 0, none: 0 };
  for (const change of log) if (change.op === 'edge.create') createdWith[change.edge.expectation?.kind ?? 'none']++;
  const weights = current.map((edge) => edge.weight);

  return {
    dir,
    entries,
    counts: {
      events,
      entities: entities.length,
      current_edges: current.length,
      ended_edges: edges.length - current.length,
      event_edges: graph.eventEdges.size,
    },
    entities_per_entry: entries > 0 ? round(entities.length / entries, 2) : 0,
    duplicates: findDuplicates(entities),
    split_candidates: findSplitCandidates(graph, eventsOf),
    resurrections: findResurrections(log),
    update_create_ratio: changes('entity.create') > 0 ? round(changes('entity.update') / changes('entity.create'), 2) : null,
    weights: {
      mean: weights.length > 0 ? round(sum(weights) / weights.length, 2) : 0,
      max: Math.max(0, ...weights),
      share_w1: weights.length > 0 ? round(weights.filter((weight) => weight === 1).length / weights.length, 3) : 0,
    },
    display_states: displayStates,
    created_with: createdWith,
    revivals: changes('edge.revive'),
    further_rounds: { total: sum(rounds), max: Math.max(0, ...rounds), entries: rounds.filter((value) => value > 0).length },
    events_with_edge: { count: eventsWithEdge.size, share: events > 0 ? round(eventsWithEdge.size / events, 3) : 0 },
    degree: summariseDegrees([...degree.values()]),
    refusals,
    llm: {
      calls: report.llm.calls,
      cached: report.llm.cached,
      prompt_tokens: report.llm.promptTokens,
      completion_tokens: report.llm.completionTokens,
    },
    duration_ms: report.duration_ms,
  };
}

function findDuplicates(entities: EntityNode[]): Metrics['duplicates'] {
  const groups = new Map<string, string[]>();
  for (const { caption } of entities) {
    const key = normalizeCaption(caption);
    groups.set(key, [...(groups.get(key) ?? []), caption]);
  }
  const found = [...groups.values()].filter((captions) => captions.length > 1);
  return { groups: found.length, surplus: sum(found.map((captions) => captions.length - 1)), examples: found.slice(0, 8) };
}

function findResurrections(log: Change[]): Metrics['resurrections'] {
  const firstId = new Map<string, string>();
  const found: Metrics['resurrections']['examples'] = [];
  for (const change of log) {
    if (change.op !== 'entity.create') continue;
    const { id, caption } = change.entity;
    const key = normalizeCaption(caption);
    const first = firstId.get(key);
    if (first) found.push({ caption, first, again: id });
    else firstId.set(key, id);
  }
  return { count: found.length, examples: found.slice(0, 8) };
}

/** Pairs of entities that share events and words of their captions, and so may be one thing. */
function findSplitCandidates(graph: Graph, eventsOf: Map<string, Set<string>>): Metrics['split_candidates'] {
  const items = [...graph.entities.values()]
    .filter((entity) => eventsOf.has(entity.id))
    .map((entity) => ({ caption: entity.caption, events: eventsOf.get(entity.id)!, tokens: new Set(tokensOf(entity.caption)) }));

  const found: Metrics['split_candidates']['examples'] = [];
  items.forEach((a, index) => {
    for (const b of items.slice(index + 1)) {
      const shared = intersectionSize(a.events, b.events);
      if (shared < 2 || shared / Math.min(a.events.size, b.events.size) < 0.5) continue;
      const common = intersectionSize(a.tokens, b.tokens);
      const similarity = common / Math.max(a.tokens.size, b.tokens.size, 1);
      if (similarity < 0.5) continue;
      // Similarity alone flags "Ana (neighbour)" and "Tom (neighbour)": one caption has to
      // contain the other, or they share at least two words.
      const contained = a.tokens.size <= b.tokens.size ? isSubset(a.tokens, b.tokens) : isSubset(b.tokens, a.tokens);
      if (!contained && common < 2) continue;
      found.push({ a: a.caption, b: b.caption, shared_events: shared, similarity: round(similarity, 2) });
    }
  });
  return { count: found.length, examples: found.slice(0, 8) };
}

const STOPWORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'of', 'in', 'on', 'at', 'to', 'for', 'with', 'my', 'me', 'i',
  'is', 'it', 'this', 'that', 'his', 'her', 'their', 'from', 'as', 'by', 'be', 'not',
]);

function tokensOf(caption: string): string[] {
  return normalizeCaption(caption)
    .split(' ')
    .filter((token) => token.length > 1 && !STOPWORDS.has(token));
}

function isSubset<T>(a: Set<T>, b: Set<T>): boolean {
  for (const value of a) if (!b.has(value)) return false;
  return true;
}

function intersectionSize<T>(a: Set<T>, b: Set<T>): number {
  let count = 0;
  for (const value of a) if (b.has(value)) count++;
  return count;
}

function summariseDegrees(degrees: number[]): { median: number; max: number } {
  if (degrees.length === 0) return { median: 0, max: 0 };
  const sorted = [...degrees].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return {
    median: sorted[middle]!,
    max: sorted[sorted.length - 1]!,
  };
}

function round(value: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function sum(values: number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

export function formatMetrics(metrics: Metrics, baseline?: Metrics): string {
  const row = (label: string, show: (from: Metrics) => string): string =>
    `${label.padEnd(20)}${show(metrics)}${baseline ? `   (baseline ${show(baseline)})` : ''}`;
  const counts = (record: Record<string, number>): string =>
    Object.entries(record).map(([name, count]) => `${name} ${count}`).join(', ');
  const seconds = (from: Metrics): string => `${round(from.duration_ms / 1000, 1)}s`;

  return [
    `eval: ${metrics.dir}${baseline ? `   baseline: ${baseline.dir}` : ''}`,
    '',
    row('entries', (from) => `${from.entries}`),
    row('events', (from) => `${from.counts.events}`),
    row('entities', (from) => `${from.counts.entities}`),
    row('current edges', (from) => `${from.counts.current_edges}`),
    row('ended edges', (from) => `${from.counts.ended_edges}`),
    row('edges from events', (from) => `${from.counts.event_edges}`),
    row('entities/entry', (from) => `${from.entities_per_entry}`),
    row('duplicates', (from) => `${from.duplicates.groups} groups / ${from.duplicates.surplus} surplus`),
    ...metrics.duplicates.examples.map((captions) => `    - ${captions.join(' | ')}`),
    row('split candidates', (from) => `${from.split_candidates.count}`),
    ...metrics.split_candidates.examples.map(
      (pair) => `    - ${pair.a} <> ${pair.b} (${pair.shared_events} shared events, caption ${pair.similarity})`,
    ),
    row('resurrections', (from) => `${from.resurrections.count}`),
    row('update:create', (from) => `${from.update_create_ratio ?? 'n/a'}`),
    row('weights (w)', (from) => `mean ${from.weights.mean}, max ${from.weights.max}, share w1 ${from.weights.share_w1}`),
    row('display states', (from) => counts(from.display_states)),
    row('created with', (from) => counts(from.created_with)),
    row('revivals', (from) => `${from.revivals}`),
    row(
      'further rounds',
      (from) => `${from.further_rounds.total} total, max ${from.further_rounds.max}/entry, in ${from.further_rounds.entries} entries`,
    ),
    row('events with an edge', (from) => `${from.events_with_edge.count}/${from.counts.events} = ${from.events_with_edge.share}`),
    row('entity degree', (from) => `median ${from.degree.median}, max ${from.degree.max}`),
    row('refusals', (from) => Object.entries(from.refusals).map(([code, count]) => `${code}:${count}`).join(', ') || 'none'),
    row(
      'llm',
      ({ llm }) => `${llm.calls} calls, ${llm.cached} cached, ${llm.prompt_tokens} prompt / ${llm.completion_tokens} completion tokens`,
    ),
    row('duration', seconds),
  ].join('\n');
}

export async function writeMetrics(dir: string, metrics: Metrics): Promise<void> {
  await writeFile(join(dir, 'eval.json'), JSON.stringify(metrics, null, 2));
}
