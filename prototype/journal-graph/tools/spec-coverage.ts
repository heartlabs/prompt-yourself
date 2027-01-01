/**
 * Which binding sentence of the specs is covered by which test or code construct.
 *
 *   npm run spec-coverage              every sentence that no test or code construct quotes; fails when
 *                                      there is one (a `MUST` needs a test of the behaviour or a code
 *                                      construct, not a test of a prompt)
 *   npm run spec-coverage -- <words>   the tests and code constructs that cover the sentences holding
 *                                      these words
 *
 * A code construct quotes in a `COVERS:` comment, see `code-constructs.ts`. Nothing here checks that
 * its design rules out every violation.
 */

import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { Covered } from '../test/support/spec-test.ts';
import { codeConstructs } from './code-constructs.ts';
import { readBlocks, REQUIREMENT_FILES, sentencesOf } from './spec-reader.ts';
import type { Block } from './spec-reader.ts';

/** Sentences no test or code construct can cover, each with the reason. */
const EXCEPTIONS: Record<string, string> = {};

const ROOT = join(import.meta.dirname, '..');

type Sentence = {
  file: string;
  section: string;
  text: string;
  /** The titles of the tests and the places of the code constructs that cover it. */
  tests: string[];
};

/** Loads every test file without running a test. */
async function collectCovered(): Promise<Covered[]> {
  process.env.SPEC_COLLECT = '1';
  const { collected } = await import('../test/support/spec-test.ts');
  for (const file of globSync('test/**/*.test.ts', { cwd: ROOT }).sort()) {
    await import(pathToFileURL(join(ROOT, file)).href);
  }
  return collected;
}

/** Reads the `COVERS:` comments of the source files. Call it after `collectCovered`. */
async function collectConstructs(): Promise<{ covered: Covered[]; malformed: string[] }> {
  const { covers } = await import('../test/support/spec-test.ts');
  const covered: Covered[] = [];
  const malformed: string[] = [];
  for (const path of globSync(['src/**/*.ts', 'ui/*.{ts,tsx}'], { cwd: ROOT }).sort()) {
    const found = codeConstructs(readFileSync(join(ROOT, path), 'utf8'), path);
    for (const { line, file, section, words } of found.markers) {
      try {
        const quotes = covers(section ? `${file}#${section}` : file, words);
        covered.push(...quotes.map((quote) => ({ ...quote, test: `code construct: ${path}:${line}` })));
      } catch (error) {
        // The words occur in several sections. Reported, so that the run still lists everything else.
        malformed.push(`${path}:${line}: ${(error as Error).message}`);
      }
    }
    malformed.push(...found.malformed.map(({ line, text }) => `${path}:${line} names no spec file or quotes nothing: ${text}`));
  }
  return { covered, malformed };
}

function isBody(block: Block): boolean {
  return block.binding && !/^\|[\s|:-]+$/.test(block.text);
}

function coverage(covered: readonly Covered[]): Sentence[] {
  return REQUIREMENT_FILES.flatMap((file) => {
    const blocks = readBlocks(file).filter(isBody);
    const headers = new Set(
      blocks.filter((block, at) => block.kind === 'row' && blocks[at - 1]?.kind !== 'row'),
    );
    const quotes = covered.filter((quote) => quote.file === file);
    return blocks
      .filter((block) => !headers.has(block))
      .flatMap((block) =>
        sentencesOf(block).map((text) => ({
          file,
          section: block.path.slice(1).join(' > '),
          text,
          tests: quotes
            .filter(({ words }) => block.text.includes(words) && (text.includes(words) || words.includes(text)))
            .filter(({ section }) => !section || block.path.includes(section))
            .filter(({ prompt }) => !prompt || !/\bMUST\b/.test(text))
            .map((quote) => quote.test),
        })),
      );
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const wanted = process.argv.slice(2).join(' ');
  const tested = await collectCovered();
  const { covered: constructs, malformed } = await collectConstructs();
  const quotes = [...tested, ...constructs];
  const sentences = coverage(quotes);
  const staleQuotes = quotes.filter(({ stale }) => stale);
  const open = sentences.filter(({ text, tests }) => tests.length === 0 && !(text in EXCEPTIONS));
  const stale = Object.keys(EXCEPTIONS).filter((text) => !sentences.some((sentence) => sentence.text === text));
  for (const { file, section, text, tests } of wanted ? sentences.filter(({ text }) => text.includes(wanted)) : open) {
    console.log(`${file} | ${section}\n  ${text}${tests.map((title) => `\n    - ${title}`).join('')}`);
  }
  for (const { file, words, test } of staleQuotes) {
    console.log(`${file} does not state (any more): "${words}"\n    - ${test}`);
  }
  for (const text of malformed) console.log(text);
  for (const text of stale) console.log(`No spec states the exception "${text}" any more.`);
  if (!wanted) {
    console.log(`${sentences.length - open.length} of ${sentences.length} binding sentences and rows are covered or excepted.`);
  }
  // Loading the test files has started node's test runner, which would print a summary of nothing.
  process.exit(!wanted && open.length + stale.length + staleQuotes.length + malformed.length > 0 ? 1 : 0);
}
