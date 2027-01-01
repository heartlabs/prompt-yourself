/**
 * SPEC: spec.md rule 22. A test names each requirement it covers by file and quoted words.
 *
 * A quote that the spec does not contain (any more) fails the test file at once, so a changed
 * sentence leads to the tests, and through them to the code, that implemented the old one.
 */

import { test } from "node:test";
import { type Block, normalise, type SpecSet } from "./spec-reader.ts";

export interface Quote {
	file: string;
	/** The heading above the sentence, where the file has the same words in several sections. */
	section?: string;
	words: string;
	/** The test checks that the agent reads the sentence, not that the system enforces it. */
	prompt?: boolean;
	stale?: boolean;
}

export interface Covered extends Quote {
	test: string;
}

/** Filled while `coverage.ts` loads the test files without running them. */
export const collected: Covered[] = [];
/** Asked at each call, because a project may load this file before the coverage starts to collect. */
const collecting = () => process.env.SPEC_COLLECT === "1";

/** A file, or `file#heading` when several sections of it say the same. */
export type Where<File extends string> = File | `${File}#${string}`;

export interface Quoting<File extends string> {
	/** Requirements by their own words: whole sentences, or enough of one to find it. */
	covers(where: Where<File>, ...quotes: string[]): Quote[];
	/**
	 * Like `covers`, for a test that checks what the agent reads. That covers only a requirement on the
	 * agent that the system does not enforce. The coverage notices a wrong use only for a `MUST`.
	 */
	prompts(where: Where<File>, ...quotes: string[]): Quote[];
}

/** What the tests of one spec set quote with. */
export function quotesFrom<File extends string>(specs: SpecSet): Quoting<File> {
	const blocks = new Map<string, Block[]>();
	const bindingBlocks = (file: string) => {
		const known = blocks.get(file) ?? specs.readBlocks(file).filter((block) => block.binding);
		blocks.set(file, known);
		return known;
	};
	const covers = (where: Where<File>, ...quotes: string[]): Quote[] => {
		const [file, section] = where.split("#") as [string, string | undefined];
		return quotes.map((quote) => {
			const words = normalise(quote);
			const hits = bindingBlocks(file).filter((block) => block.text.includes(words) && (!section || block.path.includes(section)));
			const sections = new Set(hits.map((block) => block.path.join(" > ")));
			// While the quotes are collected, the coverage reports a stale one instead.
			if (hits.length === 0 && !collecting()) throw new Error(`${where} does not state (any more): "${words}"`);
			if (sections.size > 1) throw new Error(`${file} says this in several sections, name one: "${words}"\n${[...sections].join("\n")}`);
			return { file, words, ...(section ? { section } : {}), ...(hits.length === 0 ? { stale: true } : {}) };
		});
	};
	return { covers, prompts: (where, ...quotes) => covers(where, ...quotes).map((quote) => ({ ...quote, prompt: true })) };
}

export function specTest(title: string, quotes: Quote[][], run: () => void | Promise<void>): void {
	for (const quote of quotes.flat()) collected.push({ ...quote, test: title });
	if (!collecting()) test(title, run);
}

/** A test of something the specs leave open: a workaround, a helper, old data. */
export function plainTest(title: string, run: () => void | Promise<void>): void {
	if (!collecting()) test(title, run);
}
