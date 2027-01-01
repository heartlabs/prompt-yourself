#!/usr/bin/env node
import { resolve } from 'node:path';
import { ChatClient, CancelCompile, loadEnvFiles } from './compile/llm.ts';
import { runCompile } from './compile/run.ts';
import { checkConsistency } from './compile/consistency.ts';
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
      malformedDir: `${outDir}/malformed`,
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
      const { counts } = report;
      const furtherRounds = report.entries.reduce((sum, entry) => sum + entry.further_rounds, 0);
      console.log(
        `\ndone in ${(report.duration_ms / 1000).toFixed(1)}s — ${report.entries.length} entries, ` +
          `${counts.events} events, ${counts.entities} entities, ${counts.edges} edges ` +
          `(${counts.ended_edges} ended, ${counts.revivals} revivals), ${report.refusals.length} refusals, ` +
          `${furtherRounds} further rounds; graph and change log agree`,
      );
      const byCode = new Map<string, number>();
      for (const { code } of report.refusals) byCode.set(code, (byCode.get(code) ?? 0) + 1);
      if (byCode.size > 0) {
        console.log(`refusals by code: ${[...byCode].map(([code, count]) => `${code}:${count}`).join(', ')}`);
      }
      console.log(`LLM: ${report.llm.calls} calls, ${report.llm.cached} cached, ${report.llm.retries} retries, ` +
        `${report.llm.promptTokens} prompt / ${report.llm.completionTokens} completion tokens`);
      console.log(`output in ${outDir}`);
    } catch (error) {
      if (error instanceof CancelCompile) {
        console.error(`\nCOMPILATION CANCELLED: ${error.message}`);
        console.error(`The output so far is in ${outDir}`);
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

  if (command === 'check') {
    const dirArg = args._[0];
    if (!dirArg) {
      console.error('usage: check <out-dir>');
      process.exit(1);
    }
    await checkConsistency(resolve(dirArg));
    console.log('graph and change log agree');
    return;
  }

  if (command === 'serve') {
    const dataDir = resolve(typeof args.flags.data === 'string' ? args.flags.data : './out');
    const port = typeof args.flags.port === 'string' ? Number(args.flags.port) : 4321;
    await serve({ dataDir, port, open: args.flags.open === true });
    return;
  }

  console.error('usage: journal-graph <compile|check|serve|eval> ...');
  process.exit(1);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
