import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { AbortCompile } from './llm.ts';
import type { Chat } from './llm.ts';
import { scanJournal } from './scan.ts';
import type { JournalFile } from './scan.ts';
import { resolveSingleDate, surveyJournal } from './survey.ts';
import type { DateDecision } from './survey.ts';
import { GraphStore } from './graph.ts';
import type { EdgeNode } from './graph.ts';
import { foldEdgeStates, viewEdges } from './state.ts';
import type { EdgeState } from './state.ts';
import { applyEvents, applyMutations, deriveBuildsEdges, seedAuthor } from './apply.ts';
import type { ApplyContext, ChangelogEntry, Outcome, Refusal } from './apply.ts';
import { extractEvents } from './events.ts';
import { planMutations, planRepair } from './model.ts';
import type { PromptCatalog } from './model.ts';
import { writeArtifacts } from './report.ts';
import type { CompileReport, DateReport, DayReport, Entry } from './report.ts';

const MAX_REPAIR_ROUNDS = 3;

export type CompileOptions = {
  journalDir: string;
  outDir: string;
  chat: Chat;
  log?: (message: string) => void;
  /** Only compile the first N dated entries (smoke tests / cheap iteration). */
  limit?: number;
  refreshSurvey?: boolean;
};

export async function runCompile(options: CompileOptions): Promise<CompileReport> {
  const log = options.log ?? ((message: string) => console.log(message));
  const startedAt = new Date();
  const started = Date.now();
  const { journalDir, outDir, chat } = options;

  await mkdir(outDir, { recursive: true });

  const files = await scanJournal(journalDir);
  log(`scanned ${files.length} markdown files in ${journalDir}`);

  const { strategy, decisions } = await loadOrCreateSurvey({
    chat,
    files,
    outDir,
    refreshSurvey: options.refreshSurvey ?? false,
    log,
  });

  const byPath = new Map(decisions.map((decision) => [decision.path, decision]));
  for (const file of files) {
    if (byPath.has(file.path)) continue;
    log(`  survey did not mention ${file.path}; resolving its date individually`);
    const decision = await resolveSingleDate(chat, strategy, file);
    byPath.set(file.path, decision);
    decisions.push(decision);
  }

  const skipped: { path: string; reason: string }[] = [];
  const duplicateDates: { date: string; kept: string; skipped: string }[] = [];
  const dated: { date: string; file: JournalFile }[] = [];
  const seen = new Map<string, string>();

  for (const file of files) {
    const decision = byPath.get(file.path);
    if (!decision || !decision.date) {
      skipped.push({ path: file.path, reason: decision?.reason || 'no date determined' });
      continue;
    }
    const existing = seen.get(decision.date);
    if (existing) {
      duplicateDates.push({ date: decision.date, kept: existing, skipped: file.path });
      continue;
    }
    seen.set(decision.date, file.path);
    dated.push({ date: decision.date, file });
  }
  dated.sort((a, b) => a.date.localeCompare(b.date));

  const selected = options.limit ? dated.slice(0, options.limit) : dated;
  log(
    `${dated.length} dated entries, ${skipped.length} skipped, ${duplicateDates.length} duplicate dates` +
      (options.limit ? ` — compiling first ${selected.length}` : ''),
  );

  const store = new GraphStore();
  const changelog: ChangelogEntry[] = [];
  /** Edge status and evidence, kept in step with the log for the whole run. */
  const edgeStates: Map<string, EdgeState> = new Map();
  const refusals: Refusal[] = [];
  const days: DayReport[] = [];
  const entries: Entry[] = [];
  const now = () => new Date().toISOString();

  seedAuthor({
    store,
    changelog,
    date: selected[0]?.date ?? '',
    round: 0,
    dayEventIds: [],
    touched: new Map(),
    edges: edgeStates,
    now,
  });

  const buildReport = (aborted?: string, unresolved?: Refusal[]): CompileReport => {
    const ended = [...edgeStates.values()].filter((state) => state.status === 'ended').length;
    const revived = changelog.filter((entry) => entry.op === 'edge.revive').length;
    const dates: DateReport[] = selected.map(({ date, file }) => {
      const decision = byPath.get(file.path)!;
      return { path: file.path, date, confidence: decision.confidence, reason: decision.reason };
    });
    return {
      started_at: startedAt.toISOString(),
      finished_at: new Date().toISOString(),
      duration_ms: Date.now() - started,
      model: chat.model,
      journal_dir: journalDir,
      out_dir: outDir,
      files_scanned: files.length,
      entries_compiled: entries.length,
      counts: {
        events: store.events.size,
        entities: store.entities.size,
        edges: store.edges.size,
        ended_edges: ended,
        revived_edges: revived,
      },
      llm: { ...chat.stats },
      dates,
      skipped,
      duplicate_dates: duplicateDates,
      refusals,
      days,
      ...(unresolved ? { unresolved } : {}),
      ...(aborted ? { aborted } : {}),
    };
  };

  const checkpoint = async (): Promise<void> => {
    await writeArtifacts({ outDir, store, changelog, entries, report: buildReport() });
  };

  try {
    for (let index = 0; index < selected.length; index++) {
      const { date, file } = selected[index]!;
      const touched = new Map<string, Set<string>>();
      const ctx: ApplyContext = {
        store,
        changelog,
        date,
        round: 0,
        dayEventIds: [],
        touched,
        edges: edgeStates,
        now,
      };

      const descriptions = await extractEvents({
        chat,
        strategy,
        path: file.path,
        date,
        content: file.content,
      });
      const events = applyEvents(ctx, descriptions);
      ctx.dayEventIds = events.map((event) => event.id);

      const changelogStart = changelog.length;
      const before = { entities: store.entities.size, edges: store.edges.size };

      let round = 0;
      let accepted: Outcome[] = [];
      let mutations = await planMutations({
        chat,
        strategy,
        path: file.path,
        date,
        content: file.content,
        events,
        catalog: catalogFor(store, changelog),
      });

      for (;;) {
        ctx.round = round;
        const result = applyMutations(ctx, mutations);
        accepted.push(...result.outcomes);
        if (result.refusals.length === 0) break;

        refusals.push(...result.refusals);
        if (round >= MAX_REPAIR_ROUNDS) {
          const open = result.refusals
            .map((refusal) => `[${refusal.where} #${refusal.index}] ${refusal.code}: ${refusal.message}`)
            .join('\n  ');
          throw new AbortCompile(
            `day ${date} (${file.path}) still had ${result.refusals.length} refusal(s) after ${MAX_REPAIR_ROUNDS} repair rounds:\n  ${open}`,
          );
        }
        round++;
        log(
          `  ${date} repair round ${round}/${MAX_REPAIR_ROUNDS}: ${result.refusals.length} refusal(s) — ` +
            result.refusals.map((refusal) => refusal.code).join(', '),
        );
        mutations = await planRepair({
          chat,
          strategy,
          path: file.path,
          date,
          content: file.content,
          events,
          catalog: catalogFor(store, changelog),
          round,
          accepted,
          refusals: result.refusals,
        });
      }

      const builds = deriveBuildsEdges(ctx, changelogStart);

      const outcomeCounts: Record<string, number> = {};
      for (const outcome of accepted) {
        outcomeCounts[outcome.code] = (outcomeCounts[outcome.code] ?? 0) + 1;
      }
      days.push({
        date,
        path: file.path,
        events: events.length,
        repair_rounds: round,
        outcomes: outcomeCounts,
        builds_edges: builds,
      });

      entries.push({ date, path: file.path, content: file.content });
      await checkpoint();

      log(
        [
          `[${index + 1}/${selected.length}] ${date} ${file.path}`,
          `events=${events.length}`,
          `entities=${store.entities.size} (+${store.entities.size - before.entities})`,
          `edges=${[...edgeStates.values()].filter((state) => state.status === 'current').length} (+${store.edges.size - before.edges})`,
          `rounds=${round}`,
        ].join('  '),
      );
    }
  } catch (error) {
    await checkpoint();
    const message = (error as Error).message;
    const unresolved = error instanceof AbortCompile ? refusals.slice(-50) : undefined;
    await writeArtifacts({
      outDir,
      store,
      changelog,
      entries,
      report: buildReport(message, unresolved),
    });
    throw error;
  }

  const finalReport = buildReport();
  await writeArtifacts({ outDir, store, changelog, entries, report: finalReport });
  return finalReport;
}

/**
 * The catalogue the agent sees: every entity and every entity↔entity edge, ended ones
 * included, with derived status, marker, expiry, weight and recency. SPEC: Compilation.
 */
function catalogFor(store: GraphStore, changelog: ChangelogEntry[]): PromptCatalog {
  const isRelation = (edge: EdgeNode): boolean =>
    edge.from.startsWith('ent_') && edge.to.startsWith('ent_');
  const relations = [...store.edges.values()].filter(isRelation);
  const datestampOf = (eventId: string) => store.events.get(eventId)?.datestamp;
  const today = [...store.events.values()].reduce(
    (latest, event) => (event.datestamp > latest ? event.datestamp : latest),
    '',
  );
  return {
    entities: [...store.entities.values()],
    edges: viewEdges(relations, changelog, datestampOf, today),
  };
}

async function loadOrCreateSurvey(options: {
  chat: Chat;
  files: JournalFile[];
  outDir: string;
  refreshSurvey: boolean;
  log: (message: string) => void;
}): Promise<{ strategy: string; decisions: DateDecision[] }> {
  const { chat, files, outDir, refreshSurvey, log } = options;
  const strategyPath = join(outDir, 'strategy.json');
  const datesPath = join(outDir, 'dates.json');

  if (!refreshSurvey) {
    const strategy = await readJson<{ strategy: string }>(strategyPath);
    const dates = await readJson<{ decisions: DateDecision[] }>(datesPath);
    if (strategy?.strategy && dates?.decisions) {
      const covered = dates.decisions.filter((decision) =>
        files.some((file) => file.path === decision.path),
      ).length;
      log(`reusing survey (${covered}/${files.length} files already dated)`);
      return { strategy: strategy.strategy, decisions: dates.decisions };
    }
  }

  log('surveying the journal (one LLM pass over the whole journal)');
  const survey = await surveyJournal(chat, files);
  await writeFile(
    strategyPath,
    JSON.stringify({ strategy: survey.strategy, files: files.length, surveyed_at: new Date().toISOString() }, null, 2),
  );
  await writeFile(datesPath, JSON.stringify({ decisions: survey.decisions }, null, 2));
  log(`survey produced a strategy of ${survey.strategy.length} chars and ${survey.decisions.length} date decisions`);
  return survey;
}

async function readJson<T>(path: string): Promise<T | null> {
  try {
    return JSON.parse(await readFile(path, 'utf8')) as T;
  } catch {
    return null;
  }
}
