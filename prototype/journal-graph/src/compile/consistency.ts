/** Recomputes the graph of an output folder from its change log and fails on drift. */

import { differences } from '../graph/replay.ts';
import { readOutput } from './output.ts';

export async function checkConsistency(dir: string): Promise<void> {
  const { graph, log } = await readOutput(dir);
  const found = differences(graph, log);
  if (found.length === 0) return;
  const shown = found.slice(0, 20).map((difference) => `\n  ${difference}`).join('');
  throw new Error(`the graph in ${dir} differs from its change log in ${found.length} place(s):${shown}`);
}
