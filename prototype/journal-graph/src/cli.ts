#!/usr/bin/env node
import { resolve } from 'node:path';
import { ChatClient, AbortCompile, loadEnvFiles } from './compile/llm.ts';
import { runCompile } from './compile/index.ts';
import { serve } from './serve/server.ts';
import { computeMetrics, formatMetrics, writeMetrics } from './eval/metrics.ts';

type Args = { _: string[]; flags: Record<string, string | boolean> };

function parseArgs(argv: string[]): Args {
  const result: Args = { _: [], flags: {} };
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index]!;
    if (arg.startsWith('--')) {
      const [name, inline] = arg.slice(2).split('=');
      if (inline !== undefined) {
        result.flags[name!] = inline;
      } else {
        const next = argv[index + 1];
        if (next && !next.startsWith('--')) {
          result.flags[name!] = next;
          index++;
        } else {
          result.flags[name!] = true;
        }
      }
    } else {
      result._.push(arg);
    }
  }
  return result;
}

async function main(): Promise<void> {
  loadEnvFiles();
  const [command, ...rest] = process.argv.slice(2);
  const args = parseArgs(rest);

  if (command === 'compile') {
    const journalArg = args._[0];
    if (!journalArg) {
      console.error('usage: compile <journal-dir> [--out ./out] [--model deepseek-flash] [--limit N] [--no-cache] [--refresh-survey]');
      process.exit(1);
    }
    const apiKey = process.env.DEEPSEEK_API_KEY;
    if (!apiKey) {
      console.error('DEEPSEEK_API_KEY is not set (env or .env.local)');
      process.exit(1);
    }

    const outDir = resolve(typeof args.flags.out === 'string' ? args.flags.out : './out');
    const model = typeof args.flags.model === 'string' ? args.flags.model : process.env.DEEPSEEK_MODEL || 'deepseek-flash';
    const limit = typeof args.flags.limit === 'string' ? Number(args.flags.limit) : undefined;
    const chat = new ChatClient({
      apiKey,
      model,
      cacheDir: `${outDir}/.cache/llm`,
      useCache: args.flags['no-cache'] !== true,
      log: (message) => console.log(message),
    });

    try {
      const report = await runCompile({
        journalDir: resolve(journalArg),
        outDir,
        chat,
        limit: Number.isFinite(limit) ? limit : undefined,
        refreshSurvey: args.flags['refresh-survey'] === true,
      });
      const repairRounds = report.days.reduce((sum, day) => sum + day.repair_rounds, 0);
      console.log(
        `\ndone in ${(report.duration_ms / 1000).toFixed(1)}s — ${report.entries_compiled} entries, ` +
          `${report.counts.events} events, ${report.counts.entities} entities, ${report.counts.edges} edges ` +
          `(${report.counts.ended_edges} ended, ${report.counts.revived_edges} revived), ${report.refusals.length} refusals, ` +
          `${repairRounds} repair rounds`,
      );
      const byCode = new Map<string, number>();
      for (const refusal of report.refusals) byCode.set(refusal.code, (byCode.get(refusal.code) ?? 0) + 1);
      if (byCode.size > 0) {
        console.log(
          `refusals by code: ${[...byCode.entries()].map(([code, count]) => `${code}:${count}`).join(', ')}`,
        );
      }
      console.log(`LLM: ${report.llm.calls} calls, ${report.llm.cached} cached, ${report.llm.retries} retries, ` +
        `${report.llm.promptTokens} prompt / ${report.llm.completionTokens} completion tokens`);
      console.log(`artifacts in ${outDir}`);
    } catch (error) {
      if (error instanceof AbortCompile) {
        console.error(`\nCOMPILATION ABORTED: ${error.message}`);
        console.error(`Partial artifacts are in ${outDir}`);
        process.exit(2);
      }
      throw error;
    }
    return;
  }

  if (command === 'eval') {
    const dirArg = args._[0];
    if (!dirArg) {
      console.error('usage: eval <out-dir> [--baseline <out-dir>]');
      process.exit(1);
    }
    const dir = resolve(dirArg);
    const metrics = await computeMetrics(dir);
    const baselineArg = args.flags.baseline;
    const baseline =
      typeof baselineArg === 'string' ? await computeMetrics(resolve(baselineArg)) : undefined;
    console.log(formatMetrics(metrics, baseline));
    await writeMetrics(dir, metrics);
    return;
  }

  if (command === 'serve') {
    const dataDir = resolve(typeof args.flags.data === 'string' ? args.flags.data : './out');
    const port = typeof args.flags.port === 'string' ? Number(args.flags.port) : 4321;
    await serve({ dataDir, port, open: args.flags.open === true });
    return;
  }

  console.error('usage: journal-graph <compile|serve|eval> ...');
  process.exit(1);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : error);
  process.exit(1);
});
