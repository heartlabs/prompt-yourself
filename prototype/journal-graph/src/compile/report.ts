import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { GraphStore } from './graph.ts';
import type { ChangelogEntry, Refusal } from './apply.ts';
import type { LlmStats } from './llm.ts';

export type DateReport = {
  path: string;
  date: string;
  confidence: string;
  reason: string;
};

export type DayReport = {
  date: string;
  path: string;
  events: number;
  /** Repair rounds used after the first attempt (0..3). */
  repair_rounds: number;
  outcomes: Record<string, number>;
  builds_edges: number;
};

export type CompileReport = {
  started_at: string;
  finished_at: string;
  duration_ms: number;
  model: string;
  journal_dir: string;
  out_dir: string;
  files_scanned: number;
  entries_compiled: number;
  counts: {
    events: number;
    entities: number;
    edges: number;
    ended_edges: number;
    revived_edges: number;
  };
  llm: LlmStats;
  dates: DateReport[];
  skipped: { path: string; reason: string }[];
  duplicate_dates: { date: string; kept: string; skipped: string }[];
  /** Every refusal produced by a batch, including ones fixed in a repair round. */
  refusals: Refusal[];
  days: DayReport[];
  /** Refusals still open when the compilation was aborted. */
  unresolved?: Refusal[];
  aborted?: string;
};

export type Entry = { date: string; path: string; content: string };

export async function writeArtifacts(options: {
  outDir: string;
  store: GraphStore;
  changelog: ChangelogEntry[];
  entries: Entry[];
  report: CompileReport;
}): Promise<void> {
  const { outDir, store, changelog, entries, report } = options;
  await mkdir(outDir, { recursive: true });
  await Promise.all([
    writeFile(join(outDir, 'graph.jsonl'), store.toJSONL()),
    writeFile(join(outDir, 'changelog.jsonl'), changelog.map((entry) => JSON.stringify(entry)).join('\n') + (changelog.length ? '\n' : '')),
    writeFile(join(outDir, 'entries.json'), JSON.stringify(entries, null, 2)),
    writeFile(join(outDir, 'compile-report.json'), JSON.stringify(report, null, 2)),
  ]);
}
