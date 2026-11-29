import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { legacyNormalizeCaption, normalizeCaption } from '../compile/ids.ts';
import { foldEdgeStates } from '../compile/state.ts';

export type Metrics = {
  dir: string;
  counts: { events: number; entities: number; edges: number; retired_edges: number; relations: number };
  entries_compiled: number;
  entities_per_entry: number;
  refusals: Record<string, number>;
  repair_rounds: { total: number; max: number; days_with_repairs: number };
  weights: { mean: number; max: number; share_w1: number };
  revivals: { count: number; examples: { edge: string; caption: string; weight: number; revived_by: string | null }[] };
  duplicates: {
    normalized: { groups: number; surplus: number; examples: string[][] };
    legacy: { groups: number; surplus: number };
  };
  split_candidates: { count: number; examples: { a: string; b: string; sharedEvents: number; captionSim: number }[] };
  resurrections: { count: number; examples: { caption: string; first: string; again: string }[] };
  changelog: { ops: Record<string, number>; update_create_ratio: number | null };
  builds: { events_with_builds: number; events: number; coverage: number };
  degree: { median: number; max: number };
  llm: { calls: number; cached: number; prompt_tokens: number; completion_tokens: number };
  duration_ms: number;
};

type GraphRecord = {
  type: 'event' | 'entity' | 'edge';
  id: string;
  datestamp?: string;
  caption?: string;
  from?: string;
  to?: string;
  retired?: boolean;
  retired_by?: string;
  weight?: number;
  last_event_id?: string;
};

type ChangelogRecord = {
  seq: number;
  op: string;
  target: { kind: string; id: string };
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  event_ids?: string[];
};

export async function computeMetrics(dir: string): Promise<Metrics> {
  const graphText = await readFile(join(dir, 'graph.jsonl'), 'utf8');
  const records = graphText
    .split('\n')
    .filter((line) => line.trim())
    .map((line) => JSON.parse(line) as GraphRecord);

  const events = records.filter((record) => record.type === 'event');
  const entities = records.filter((record) => record.type === 'entity');
  const edges = records.filter((record) => record.type === 'edge');
  const relations = edges.filter(
    (edge) => edge.caption !== 'builds' && edge.from?.startsWith('ent_') && edge.to?.startsWith('ent_'),
  );

  const changelog = await readChangelog(join(dir, 'changelog.jsonl'));
  const report = await readJson<{
    entries_compiled?: number;
    refusals?: { code: string }[];
    unresolved?: { code: string }[];
    days?: { repair_rounds: number }[];
    llm?: { calls: number; cached: number; promptTokens: number; completionTokens: number };
    duration_ms?: number;
  }>(join(dir, 'compile-report.json'));

  const refusals: Record<string, number> = {};
  for (const refusal of report?.refusals ?? []) {
    refusals[refusal.code] = (refusals[refusal.code] ?? 0) + 1;
  }
  for (const refusal of report?.unresolved ?? []) {
    refusals[`${refusal.code} (unresolved)`] = (refusals[`${refusal.code} (unresolved)`] ?? 0) + 1;
  }

  const rounds = (report?.days ?? []).map((day) => day.repair_rounds ?? 0);

  const normalizedGroups = groupByCaption(entities, normalizeCaption);
  const legacyGroups = groupByCaption(entities, legacyNormalizeCaption);

  const eventNeighbours = new Map<string, Set<string>>();
  const entityDegree = new Map<string, number>();
  for (const edge of edges) {
    if (edge.retired) continue;
    if (edge.from?.startsWith('ev_') && edge.to) {
      const set = eventNeighbours.get(edge.to) ?? new Set<string>();
      set.add(edge.from);
      eventNeighbours.set(edge.to, set);
    }
    for (const id of [edge.from, edge.to]) {
      if (id?.startsWith('ent_')) entityDegree.set(id, (entityDegree.get(id) ?? 0) + 1);
    }
  }

  const buildsByEvent = new Set<string>();
  for (const edge of edges) {
    if (edge.caption === 'builds' && edge.from?.startsWith('ev_') && !edge.retired) {
      buildsByEvent.add(edge.from);
    }
  }

  // Status and weight are derived: the stored edge carries neither.
  const states = foldEdgeStates(changelog);
  for (const edge of edges) {
    const state = states.get(edge.id);
    edge.weight = state?.evidence.size ?? 0;
    edge.retired = state?.status === 'ended';
    edge.retired_by = state?.endedBy;
  }

  const opCounts: Record<string, number> = {};
  for (const entry of changelog) opCounts[entry.op] = (opCounts[entry.op] ?? 0) + 1;
  const creates = opCounts['entity.create'] ?? 0;
  const updates =
    (opCounts['entity.update_caption'] ?? 0) + (opCounts['entity.update_description'] ?? 0);

  const activeRelations = relations.filter((edge) => !edge.retired);

  return {
    dir,
    counts: {
      events: events.length,
      entities: entities.length,
      edges: edges.length,
      retired_edges: edges.filter((edge) => edge.retired).length,
      relations: activeRelations.length,
    },
    entries_compiled: report?.entries_compiled ?? 0,
    entities_per_entry:
      report?.entries_compiled && report.entries_compiled > 0
        ? round(entities.length / report.entries_compiled, 2)
        : 0,
    refusals,
    repair_rounds: {
      total: rounds.reduce((sum, value) => sum + value, 0),
      max: rounds.length > 0 ? Math.max(...rounds) : 0,
      days_with_repairs: rounds.filter((value) => value > 0).length,
    },
    weights: summarizeWeights(activeRelations),
    revivals: findRevivals(changelog, edges),
    duplicates: {
      normalized: summarizeGroups(normalizedGroups),
      legacy: summarizeGroups(legacyGroups),
    },
    split_candidates: findSplitCandidates(entities, eventNeighbours),
    resurrections: findResurrections(changelog),
    changelog: {
      ops: opCounts,
      update_create_ratio: creates > 0 ? round(updates / creates, 2) : null,
    },
    builds: {
      events_with_builds: buildsByEvent.size,
      events: events.length,
      coverage: events.length > 0 ? round(buildsByEvent.size / events.length, 3) : 0,
    },
    degree: summariseDegrees([...entityDegree.values()]),
    llm: {
      calls: report?.llm?.calls ?? 0,
      cached: report?.llm?.cached ?? 0,
      prompt_tokens: report?.llm?.promptTokens ?? 0,
      completion_tokens: report?.llm?.completionTokens ?? 0,
    },
    duration_ms: report?.duration_ms ?? 0,
  };
}

function summarizeWeights(relations: GraphRecord[]): Metrics['weights'] {
  if (relations.length === 0) return { mean: 0, max: 0, share_w1: 0 };
  const weights = relations.map((edge) => edge.weight ?? 1);
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  return {
    mean: round(total / weights.length, 2),
    max: Math.max(...weights),
    share_w1: round(weights.filter((weight) => weight === 1).length / weights.length, 3),
  };
}

function findRevivals(changelog: ChangelogRecord[], edges: GraphRecord[]): Metrics['revivals'] {
  const byId = new Map(edges.map((edge) => [edge.id, edge]));
  const found: Metrics['revivals']['examples'] = [];
  for (const entry of changelog) {
    if (entry.op !== 'edge.revive') continue;
    const edge = byId.get(entry.target.id);
    found.push({
      edge: entry.target.id,
      caption: edge?.caption ?? '',
      weight: edge?.weight ?? 0,
      revived_by: entry.event_ids?.[0] ?? null,
    });
  }
  return { count: found.length, examples: found.slice(0, 8) };
}

function groupByCaption(entities: GraphRecord[], normalize: (value: string) => string): Map<string, string[]> {
  const groups = new Map<string, string[]>();
  for (const entity of entities) {
    const key = normalize(entity.caption ?? '');
    if (!key) continue;
    const list = groups.get(key);
    if (list) list.push(entity.caption ?? entity.id);
    else groups.set(key, [entity.caption ?? entity.id]);
  }
  return groups;
}

function summarizeGroups(groups: Map<string, string[]>): { groups: number; surplus: number; examples: string[][] } {
  const dupes = [...groups.values()].filter((captions) => captions.length > 1);
  return {
    groups: dupes.length,
    surplus: dupes.reduce((sum, captions) => sum + captions.length - 1, 0),
    examples: dupes.slice(0, 8),
  };
}

function findResurrections(changelog: ChangelogRecord[]): Metrics['resurrections'] {
  const firstSeen = new Map<string, string>();
  const found: { caption: string; first: string; again: string }[] = [];
  for (const entry of changelog) {
    if (entry.op !== 'entity.create') continue;
    const caption = String(entry.after?.caption ?? '');
    const key = normalizeCaption(caption);
    if (!key) continue;
    const first = firstSeen.get(key);
    if (first && first !== entry.target.id) {
      found.push({ caption, first, again: entry.target.id });
    } else if (!first) {
      firstSeen.set(key, entry.target.id);
    }
  }
  return { count: found.length, examples: found.slice(0, 8) };
}

function findSplitCandidates(
  entities: GraphRecord[],
  eventNeighbours: Map<string, Set<string>>,
): Metrics['split_candidates'] {
  const withNeighbours = entities
    .filter((entity) => (eventNeighbours.get(entity.id)?.size ?? 0) > 0)
    .map((entity) => ({
      entity,
      neighbours: eventNeighbours.get(entity.id)!,
      tokens: new Set(tokensOf(entity.caption ?? '')),
    }));

  const found: { a: string; b: string; sharedEvents: number; captionSim: number }[] = [];
  for (let left = 0; left < withNeighbours.length; left++) {
    for (let right = left + 1; right < withNeighbours.length; right++) {
      const a = withNeighbours[left]!;
      const b = withNeighbours[right]!;
      const shared = intersectionSize(a.neighbours, b.neighbours);
      const smaller = Math.min(a.neighbours.size, b.neighbours.size);
      if (smaller === 0 || shared / smaller < 0.5) continue;
      const captionSim = intersectionSize(a.tokens, b.tokens) / Math.max(a.tokens.size, b.tokens.size, 1);
      if (captionSim < 0.5) continue;
      if (shared < 2) continue;
      // Jaccard alone flags "Carmen (daughter)" vs "Verena (daughter)"; require one caption
      // to be contained in the other, or at least two shared words.
      const containment = a.tokens.size <= b.tokens.size ? isSubset(a.tokens, b.tokens) : isSubset(b.tokens, a.tokens);
      if (!containment && intersectionSize(a.tokens, b.tokens) < 2) continue;
      found.push({
        a: a.entity.caption ?? a.entity.id,
        b: b.entity.caption ?? b.entity.id,
        sharedEvents: shared,
        captionSim: round(captionSim, 2),
      });
    }
  }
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

async function readJson<T>(path: string): Promise<T | null> {
  try {
    return JSON.parse(await readFile(path, 'utf8')) as T;
  } catch {
    return null;
  }
}

async function readChangelog(path: string): Promise<ChangelogRecord[]> {
  try {
    return (await readFile(path, 'utf8'))
      .split('\n')
      .filter((line) => line.trim())
      .map((line) => JSON.parse(line) as ChangelogRecord);
  } catch {
    return [];
  }
}

export function formatMetrics(metrics: Metrics, baseline?: Metrics): string {
  const lines: string[] = [];
  const delta = (current: number, previous: number | undefined, digits = 2): string => {
    if (previous === undefined) return '';
    const diff = round(current - previous, digits);
    if (diff === 0) return ' (=)';
    return diff > 0 ? ` (+${diff})` : ` (${diff})`;
  };

  lines.push(`eval: ${metrics.dir}${baseline ? `   baseline: ${baseline.dir}` : ''}`);
  lines.push('');
  lines.push(`entries            ${metrics.entries_compiled}${delta(metrics.entries_compiled, baseline?.entries_compiled, 0)}`);
  lines.push(`events             ${metrics.counts.events}${delta(metrics.counts.events, baseline?.counts.events, 0)}`);
  lines.push(`entities           ${metrics.counts.entities}${delta(metrics.counts.entities, baseline?.counts.entities, 0)}`);
  lines.push(`edges              ${metrics.counts.edges}${delta(metrics.counts.edges, baseline?.counts.edges, 0)}`);
  lines.push(`  relations        ${metrics.counts.relations}`);
  lines.push(`  retired          ${metrics.counts.retired_edges}`);
  lines.push(`entities/entry     ${metrics.entities_per_entry}${delta(metrics.entities_per_entry, baseline?.entities_per_entry)}`);
  lines.push(
    `dupes (new match)  ${metrics.duplicates.normalized.groups} groups / ${metrics.duplicates.normalized.surplus} surplus` +
      (baseline ? ` (baseline ${baseline.duplicates.normalized.groups}/${baseline.duplicates.normalized.surplus})` : ''),
  );
  lines.push(
    `dupes (old match)  ${metrics.duplicates.legacy.groups} groups / ${metrics.duplicates.legacy.surplus} surplus` +
      (baseline ? ` (baseline ${baseline.duplicates.legacy.groups}/${baseline.duplicates.legacy.surplus})` : ''),
  );
  for (const example of metrics.duplicates.normalized.examples) {
    lines.push(`    - ${example.join(' | ')}`);
  }
  lines.push(
    `split candidates   ${metrics.split_candidates.count}` +
      (baseline ? ` (baseline ${baseline.split_candidates.count})` : ''),
  );
  for (const example of metrics.split_candidates.examples) {
    lines.push(`    - ${example.a} <> ${example.b} (${example.sharedEvents} shared events, caption ${example.captionSim})`);
  }
  lines.push(
    `resurrections      ${metrics.resurrections.count}` +
      (baseline ? ` (baseline ${baseline.resurrections.count})` : ''),
  );
  lines.push(
    `update:create      ${metrics.changelog.update_create_ratio ?? 'n/a'}` +
      (baseline ? ` (baseline ${baseline.changelog.update_create_ratio ?? 'n/a'})` : ''),
  );
  lines.push(
    `weights (w)        mean ${metrics.weights.mean}, max ${metrics.weights.max}, share w1 ${metrics.weights.share_w1}`,
  );
  lines.push(
    `revived edges      ${metrics.revivals.count}` +
      (baseline ? ` (baseline ${baseline.revivals.count})` : ''),
  );
  for (const example of metrics.revivals.examples) {
    lines.push(`    - ${example.edge} "${example.caption}" w${example.weight} by ${example.revived_by ?? '?'}`);
  }
  lines.push(
    `repair rounds      ${metrics.repair_rounds.total} total, max ${metrics.repair_rounds.max}/day, ` +
      `${metrics.repair_rounds.days_with_repairs} day(s) repaired` +
      (baseline ? ` (baseline ${baseline.repair_rounds.total})` : ''),
  );
  lines.push(
    `builds coverage    ${metrics.builds.events_with_builds}/${metrics.builds.events} = ${metrics.builds.coverage}`,
  );
  lines.push(`entity degree      median ${metrics.degree.median}, max ${metrics.degree.max}`);
  lines.push(
    `refusals           ${Object.entries(metrics.refusals).map(([code, count]) => `${code}:${count}`).join(', ') || 'none'}`,
  );
  lines.push(
    `llm                ${metrics.llm.calls} calls, ${metrics.llm.cached} cached, ` +
      `${metrics.llm.prompt_tokens} prompt / ${metrics.llm.completion_tokens} completion tokens`,
  );
  lines.push(`duration           ${round(metrics.duration_ms / 1000, 1)}s`);
  lines.push('');
  lines.push('note: on a graph built with old matching, the gap between the two dupe lines is what the fix catches.');
  return lines.join('\n');
}

export async function writeMetrics(dir: string, metrics: Metrics): Promise<void> {
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, 'eval.json'), JSON.stringify(metrics, null, 2));
}
