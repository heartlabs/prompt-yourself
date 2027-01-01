/** Compiles a journal folder into an output folder. SPEC: ../../specs/compilation.md. */

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { compilationOf } from '../graph/apply.ts';
import { deriveEdges } from '../graph/derive.ts';
import { initialGraph } from '../graph/types.ts';
import { checkConsistency } from './consistency.ts';
import { compileEntry } from './entry.ts';
import { CancelCompile } from './llm.ts';
import type { Chat } from './llm.ts';
import { writeOutput } from './output.ts';
import type { Entry } from './output.ts';
import type { CompileReport } from './report.ts';
import { scanJournal } from './scan.ts';
import type { JournalFile } from './scan.ts';
import { resolveSingleDate, surveyJournal } from './survey.ts';
import type { DateDecision, SurveyResult } from './survey.ts';

export type CompileOptions = {
  journalDir: string;
  outDir: string;
  chat: Chat;
  log?: (message: string) => void;
  /** Compiles only the first N dated entries. */
  limit?: number;
  refreshSurvey?: boolean;
};

export async function runCompile(options: CompileOptions): Promise<CompileReport> {
  const { journalDir, outDir, chat, limit } = options;
  const log = options.log ?? ((message: string) => console.log(message));
  const started = new Date();
  await mkdir(outDir, { recursive: true });

  const files = await scanJournal(journalDir);
  log(`scanned ${files.length} markdown files in ${journalDir}`);
  const { strategy, decisions } = await loadOrCreateSurvey({ chat, files, outDir, refresh: options.refreshSurvey ?? false, log });
  const byPath = new Map(decisions.map((decision) => [decision.path, decision]));
  for (const file of files) {
    if (byPath.has(file.path)) continue;
    log(`  the survey did not mention ${file.path}; dating it on its own`);
    byPath.set(file.path, await resolveSingleDate(chat, strategy, file));
  }

  const { dated, skipped, duplicateDates } = orderByDate(files, byPath);
  const selected = limit ? dated.slice(0, limit) : dated;
  log(
    `${dated.length} dated entries, ${skipped.length} skipped, ${duplicateDates.length} duplicate dates` +
      (limit ? `, compiling the first ${selected.length}` : ''),
  );

  const compilation = compilationOf(initialGraph());
  const { graph } = compilation;
  const compiled: Entry[] = [];
  const report: CompileReport = {
    started_at: started.toISOString(),
    finished_at: '',
    duration_ms: 0,
    model: chat.model,
    journal_dir: journalDir,
    files_scanned: files.length,
    counts: { events: 0, entities: 0, edges: 0, ended_edges: 0, revivals: 0, event_edges: 0 },
    llm: chat.stats,
    dates: selected.map(({ path }) => ({ ...byPath.get(path)!, date: byPath.get(path)!.date! })),
    skipped,
    duplicate_dates: duplicateDates,
    entries: [],
    outcomes: [],
    refusals: [],
  };
  const save = async (): Promise<void> => {
    const finished = new Date();
    report.finished_at = finished.toISOString();
    report.duration_ms = finished.getTime() - started.getTime();
    report.counts = {
      events: graph.events.size,
      entities: graph.entities.size,
      edges: graph.edges.size,
      ended_edges: [...deriveEdges(graph, compilation.log).values()].filter((edge) => edge.ended).length,
      revivals: compilation.log.filter((change) => change.op === 'edge.revive').length,
      event_edges: graph.eventEdges.size,
    };
    await writeOutput(outDir, { graph, log: compilation.log, entries: compiled, report });
  };

  try {
    for (const entry of selected) {
      const before = { entities: graph.entities.size, edges: graph.edges.size };
      const entryReport = await compileEntry({ chat, strategy, compilation, entry, report, log });
      report.entries.push(entryReport);
      compiled.push(entry);
      await save();
      log(
        [
          `[${compiled.length}/${selected.length}] ${entry.date} ${entry.path}`,
          `events=${entryReport.events}`,
          `entities=${graph.entities.size} (+${graph.entities.size - before.entities})`,
          `edges=${graph.edges.size} (+${graph.edges.size - before.edges})`,
          `further rounds=${entryReport.further_rounds}`,
        ].join('  '),
      );
    }
  } catch (error) {
    report.cancelled = {
      reason: (error as Error).message,
      open: error instanceof CancelCompile ? error.open : [],
    };
    await save();
    throw error;
  }

  await save();
  await checkConsistency(outDir);
  return report;
}

/** The dated entries in chronological order. Of several files with one date the first one counts. */
function orderByDate(
  files: JournalFile[],
  decisions: Map<string, DateDecision>,
): { dated: Entry[]; skipped: CompileReport['skipped']; duplicateDates: CompileReport['duplicate_dates'] } {
  const skipped: CompileReport['skipped'] = [];
  const duplicateDates: CompileReport['duplicate_dates'] = [];
  const byDate = new Map<string, Entry>();
  for (const { path, content } of files) {
    const { date, reason } = decisions.get(path)!;
    const kept = date ? byDate.get(date) : undefined;
    if (!date) skipped.push({ path, reason: reason || 'no date determined' });
    else if (kept) duplicateDates.push({ date, kept: kept.path, skipped: path });
    else byDate.set(date, { date, path, content });
  }
  const dated = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
  return { dated, skipped, duplicateDates };
}

async function loadOrCreateSurvey(options: {
  chat: Chat;
  files: JournalFile[];
  outDir: string;
  refresh: boolean;
  log: (message: string) => void;
}): Promise<SurveyResult> {
  const { chat, files, outDir, refresh, log } = options;
  const strategyPath = join(outDir, 'strategy.json');
  const datesPath = join(outDir, 'dates.json');

  if (!refresh) {
    const stored = await readJson<{ strategy: string }>(strategyPath);
    const dates = await readJson<{ decisions: DateDecision[] }>(datesPath);
    if (stored?.strategy && dates?.decisions) {
      log(`reusing the survey in ${outDir}`);
      return { strategy: stored.strategy, decisions: dates.decisions };
    }
  }

  log('surveying the whole journal');
  const survey = await surveyJournal(chat, files);
  await writeFile(
    strategyPath,
    JSON.stringify({ strategy: survey.strategy, files: files.length, surveyed_at: new Date().toISOString() }, null, 2),
  );
  await writeFile(datesPath, JSON.stringify({ decisions: survey.decisions }, null, 2));
  log(`the strategy has ${survey.strategy.length} characters, ${survey.decisions.length} files have a date decision`);
  return survey;
}

async function readJson<T>(path: string): Promise<T | null> {
  try {
    return JSON.parse(await readFile(path, 'utf8')) as T;
  } catch {
    return null;
  }
}
