/**
 * SPEC: spec.md rule 22. Which binding sentence is covered by which test or code construct.
 *
 * A project gives its `Project` to `runCoverage`, in a script of its own. With that script behind
 * `npm run spec-coverage`:
 *
 *   npm run spec-coverage              every sentence that no test or code construct quotes; fails
 *                                      when there is one (a `MUST` needs a test of the behaviour or a
 *                                      code construct, not a test of a prompt)
 *   npm run spec-coverage -- <words>   the tests and code constructs that cover the sentences holding
 *                                      these words
 *
 * A code construct quotes in a `COVERS:` comment, see `code-constructs.ts`. Nothing here checks that
 * its design rules out every violation. Nor does it notice a statement on the system without a `MUST`
 * that only a test of a prompt quotes.
 */

import { globSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { codeConstructs } from "./code-constructs.ts";
import { type Block, isSeparator, sentencesOf, type SpecSet } from "./spec-reader.ts";
import type { Covered } from "./spec-test.ts";

export interface Project {
	/** The folder from which the globs and the reported places count. */
	root: string;
	specs: SpecSet;
	/** The requirement files whose sentences need a test or a code construct. */
	files: readonly string[];
	/** Where the `COVERS:` comments are. A test file among them is left out. */
	sources: string;
	tests: string;
	/** Sentences no test or code construct can cover, each with the reason. */
	exceptions: Readonly<Record<string, string>>;
}

interface Sentence {
	file: string;
	section: string;
	text: string;
	/** The titles of the tests and the places of the code constructs that cover it. */
	tests: string[];
}

/** Loads every test file without running a test. */
async function collectCovered({ root, tests }: Project): Promise<Covered[]> {
	process.env.SPEC_COLLECT = "1";
	const { collected } = await import("./spec-test.ts");
	for (const file of globSync(tests, { cwd: root }).sort()) {
		await import(pathToFileURL(join(root, file)).href);
	}
	return collected;
}

/** Reads the `COVERS:` comments of the source files. Call it after `collectCovered`. */
async function collectConstructs({ root, specs, files, sources }: Project): Promise<{ covered: Covered[]; malformed: string[] }> {
	const { covers } = (await import("./spec-test.ts")).quotesFrom<string>(specs);
	const covered: Covered[] = [];
	const malformed: string[] = [];
	for (const path of globSync(sources, { cwd: root }).sort()) {
		if (/\.test\.tsx?$/.test(path)) continue;
		const found = codeConstructs(readFileSync(join(root, path), "utf8"), files, path);
		for (const { line, file, section, words } of found.markers) {
			try {
				const quotes = covers(section ? `${file}#${section}` : file, words);
				covered.push(...quotes.map((quote) => ({ ...quote, test: `code construct: ${path}:${line}` })));
			} catch (error) {
				// The words occur in several sections. Reported, so the run still lists everything else.
				malformed.push(`${path}:${line}: ${(error as Error).message}`);
			}
		}
		malformed.push(...found.malformed.map(({ line, text }) => `${path}:${line} names no known spec file or quotes nothing: ${text}`));
	}
	return { covered, malformed };
}

function coverage({ specs, files }: Project, covered: readonly Covered[]): Sentence[] {
	return files.flatMap((file) => {
		const blocks = specs.readBlocks(file).filter((block) => block.binding && !isSeparator(block));
		const headers = new Set<Block>(blocks.filter((block, at) => block.kind === "row" && blocks[at - 1]?.kind !== "row"));
		const quotes = covered.filter((quote) => quote.file === file);
		return blocks
			.filter((block) => !headers.has(block))
			.flatMap((block) =>
				sentencesOf(block).map((text) => ({
					file,
					section: block.path.slice(1).join(" > "),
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

/** The whole command: prints what it finds and ends the process, with 1 when something is uncovered. */
export async function runCoverage(project: Project, words: readonly string[]): Promise<never> {
	const wanted = words.join(" ");
	const tested = await collectCovered(project);
	const { covered: constructs, malformed } = await collectConstructs(project);
	const quotes = [...tested, ...constructs];
	const sentences = coverage(project, quotes);
	const staleQuotes = quotes.filter(({ stale }) => stale);
	const open = sentences.filter(({ text, tests }) => tests.length === 0 && !(text in project.exceptions));
	const stale = Object.keys(project.exceptions).filter((text) => !sentences.some((sentence) => sentence.text === text));
	const listed = wanted ? sentences.filter(({ text }) => text.includes(wanted)) : open;
	for (const { file, section, text, tests } of listed) {
		console.log(`${file} | ${section}\n  ${text}${tests.map((test) => `\n    - ${test}`).join("")}`);
	}
	for (const { file, words, test } of staleQuotes) console.log(`${file} does not state (any more): "${words}"\n    - ${test}`);
	for (const text of malformed) console.log(text);
	for (const text of stale) console.log(`No spec states the exception "${text}" any more.`);
	if (!wanted) console.log(`${sentences.length - open.length} of ${sentences.length} binding sentences and rows are covered or excepted.`);
	if (listed.some((sentence) => open.includes(sentence))) {
		const rules = relative(project.root, fileURLToPath(new URL("../specs/spec.md", import.meta.url)));
		console.log(`What covers a requirement: ${rules}, rule 22.`);
	}
	// Loading the test files has started node's test runner, which would print a summary of nothing.
	process.exit(!wanted && open.length + stale.length + staleQuotes.length + malformed.length > 0 ? 1 : 0);
}
