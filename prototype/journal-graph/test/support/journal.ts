/** A journal on disk, a compile agent that answers from a script, and a full run over both. */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after } from 'node:test';
import type { Chat, LlmCall } from '../../src/compile/llm.ts';
import { runCompile } from '../../src/compile/run.ts';
import type { CompileOptions } from '../../src/compile/run.ts';

const folders: string[] = [];
after(() => {
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

export function tempFolder(files: Record<string, string> = {}): string {
  const folder = mkdtempSync(join(tmpdir(), 'journal-graph-'));
  folders.push(folder);
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), content);
  }
  return folder;
}

export const STRATEGY = 'The path is the date. Every line is one event.';

/**
 * Answers the survey by itself: the strategy above, and for every file the date in its content
 * ("date: YYYY-MM-DD") or none. An event is a line that starts with "* ". `update` answers the rest.
 */
export function fakeAgent(update: (call: LlmCall, round: number) => unknown = () => ({})): Chat & { seen: LlmCall[] } {
  const seen: LlmCall[] = [];
  const dateIn = (text: string) => /^date: (\S+)$/m.exec(text)?.[1] ?? null;
  const respond = (call: LlmCall): unknown => {
    if (call.label.startsWith('survey')) return { strategy: STRATEGY };
    if (call.label.startsWith('dates')) {
      const files = call.user.split(/^\[(?=\d+\] )/m).slice(1);
      return { dates: files.map((text) => ({ n: Number.parseInt(text, 10), date: dateIn(text) })) };
    }
    if (call.label.startsWith('events')) {
      return { events: [...call.user.matchAll(/^\* (.*)$/gm)].map(([, description]) => ({ description })) };
    }
    return update(call, Number(/further round (\d)/.exec(call.label)?.[1] ?? 0));
  };
  return {
    seen,
    model: 'fake',
    stats: { calls: 0, cached: 0, retries: 0, promptTokens: 0, completionTokens: 0 },
    async json(call, schema) {
      seen.push(call);
      return schema.parse(respond(call));
    },
  };
}

export async function compile(files: Record<string, string>, chat: Chat, more: Partial<CompileOptions> = {}) {
  const outDir = more.outDir ?? tempFolder();
  const report = await runCompile({ journalDir: tempFolder(files), outDir, chat, log: () => {}, ...more });
  return { outDir, report };
}
