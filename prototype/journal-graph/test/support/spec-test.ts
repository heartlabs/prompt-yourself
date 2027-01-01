/**
 * A test names each requirement it covers by file and quoted words.
 *
 * A quote that the spec does not contain (any more) fails the test file at once, so a changed
 * sentence leads to the tests, and through them to the code, that implemented the old one.
 */

import { test } from 'node:test';
import { normalise, readBlocks } from '../../tools/spec-reader.ts';
import type { Block, SpecFile } from '../../tools/spec-reader.ts';

export type Quote = {
  file: SpecFile;
  /** The heading above the sentence, where the file has the same words in several sections. */
  section?: string;
  words: string;
  /** The test checks that the compile agent reads the sentence, not that it is enforced. */
  prompt?: boolean;
  stale?: boolean;
};

export type Covered = Quote & { test: string };

/** Filled while `tools/spec-coverage.ts` loads the test files without running them. */
export const collected: Covered[] = [];
const COLLECTING = process.env.SPEC_COLLECT === '1';

const blocks = new Map<SpecFile, Block[]>();

function bindingBlocks(file: SpecFile): Block[] {
  const known = blocks.get(file) ?? readBlocks(file).filter((block) => block.binding);
  blocks.set(file, known);
  return known;
}

/**
 * Requirements by their own words: whole sentences, or enough of one to find it. `where` is a
 * file, or `file#heading` when several sections say the same.
 */
export function covers(where: SpecFile | `${SpecFile}#${string}`, ...quotes: string[]): Quote[] {
  const [file, section] = where.split('#') as [SpecFile, string | undefined];
  return quotes.map((quote) => {
    const words = normalise(quote);
    const hits = bindingBlocks(file).filter(
      (block) => block.text.includes(words) && (!section || block.path.includes(section)),
    );
    const sections = new Set(hits.map((block) => block.path.join(' > ')));
    // While the quotes are collected, `npm run spec-coverage` reports a stale one instead.
    if (hits.length === 0 && !COLLECTING) {
      throw new Error(`${where} does not state (any more): "${words}"`);
    }
    if (sections.size > 1) {
      throw new Error(`${file} says this in several sections, name one: "${words}"\n${[...sections].join('\n')}`);
    }
    return { file, words, ...(section ? { section } : {}), ...(hits.length === 0 ? { stale: true } : {}) };
  });
}

/** Like `covers`, for a test of what the compile agent reads. That does not cover a `MUST`. */
export function prompts(where: SpecFile | `${SpecFile}#${string}`, ...quotes: string[]): Quote[] {
  return covers(where, ...quotes).map((quote) => ({ ...quote, prompt: true }));
}

export function specTest(title: string, quotes: Quote[][], run: () => void | Promise<void>): void {
  for (const quote of quotes.flat()) collected.push({ ...quote, test: title });
  if (!COLLECTING) test(title, run);
}

/** A test of something the specs leave open. */
export function plainTest(title: string, run: () => void | Promise<void>): void {
  if (!COLLECTING) test(title, run);
}
