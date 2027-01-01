/**
 * Reads a spec set as data, for the tools here and for the tests and generators of a project.
 *
 * It follows the format `specs/spec.md` fixes: a section headed `Context` or `About`, a `*Why:*`
 * line and a pointer line bind nothing; every other sentence and table row is a requirement.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";

export type BlockKind = "text" | "bullet" | "why" | "example" | "pointer" | "row" | "quote";

export interface Block {
	file: string;
	/** Headings from the title down to the section holding the block. */
	path: string[];
	kind: BlockKind;
	/** The block on one line, without its bullet. */
	text: string;
	binding: boolean;
	/** The line of the file where the block begins. */
	line: number;
	/** Where the text of each of its lines begins in `text`. */
	starts: number[];
}

export interface Heading {
	line: number;
	depth: number;
	text: string;
}

/** One folder of specs. Every file is named relative to the folder. */
export interface SpecSet {
	/** The lines of a file as they are. */
	source(file: string): string[];
	readBlocks(file: string): Block[];
	headings(file: string): Heading[];
	/** The blocks directly in the section whose heading path ends with `section`. */
	sectionBlocks(file: string, section: readonly string[]): Block[];
	/** The body rows of the only table in a section, one string per cell, without backticks. */
	tableRows(file: string, section: readonly string[]): string[][];
	/** Headings below `parent`, one level deeper, in file order. */
	subheadings(file: string, parent: string): string[];
}

export function normalise(text: string): string {
	return text.replace(/\s+/g, " ").trim();
}

/** The line of the file that holds the character at `offset` of the block's text. */
export function lineAt(block: Block, offset: number): number {
	return block.line + Math.max(0, block.starts.findLastIndex((start) => start <= offset));
}

/** Whether a row only separates the head of a table from its body. */
export function isSeparator(block: Block): boolean {
	return block.kind === "row" && /^\|[\s|:-]+$/.test(block.text);
}

/** The sentences of a block. A table row counts as one. */
export function sentencesOf(block: Block): string[] {
	if (block.kind === "row") return [block.text];
	return block.text.split(/(?<=[.!?]\)?)\s+(?=[A-Z`*"])/).map(normalise).filter(Boolean);
}

export function specSet(dir: string): SpecSet {
	const source = (file: string) => readFileSync(join(dir, file), "utf8").split("\n");
	const prose = (file: string) => withoutFences(source(file));
	const readBlocks = (file: string) => blocksOf(file, prose(file));
	const sectionBlocks = (file: string, section: readonly string[]) => {
		const found = readBlocks(file).filter((block) => inSection(block, section));
		if (found.length === 0) throw new Error(`${file}: no section "${section.join(" > ")}"`);
		return found;
	};
	return {
		source,
		readBlocks,
		headings: (file) =>
			prose(file).flatMap((line, at) => {
				const heading = headingIn(line);
				return heading ? [{ line: at + 1, ...heading }] : [];
			}),
		sectionBlocks,
		tableRows: (file, section) =>
			sectionBlocks(file, section)
				.filter((block) => block.kind === "row" && !isSeparator(block))
				.map((block) => block.text.split("|").slice(1, -1).map((cell) => cell.replace(/`/g, "").trim()))
				.slice(1),
		subheadings: (file, parent) => {
			const found: string[] = [];
			for (const block of readBlocks(file)) {
				const at = block.path.indexOf(parent);
				const child = at >= 0 ? block.path[at + 1] : undefined;
				if (child && !found.includes(child)) found.push(child);
			}
			return found;
		},
	};
}

/** Empties the lines of fenced code, which is neither prose nor a heading. */
function withoutFences(lines: readonly string[]): string[] {
	let fence: string | null = null;
	return lines.map((line) => {
		if (fence === null) {
			// Backticks later in the line make it inline code, not a fence.
			fence = /^\s*(`{3,}(?=[^`]*$)|~{3,})/.exec(line)?.[1] ?? null;
			return fence === null ? line : "";
		}
		// Only a bare fence of the same character, at least as long, closes the block.
		const end = /^\s*(`{3,}|~{3,})\s*$/.exec(line)?.[1];
		if (end?.startsWith(fence)) fence = null;
		return "";
	});
}

function headingIn(line: string): { depth: number; text: string } | null {
	const heading = /^(#+) (.*)$/.exec(line);
	return heading && { depth: heading[1]!.length, text: heading[2]!.trim() };
}

function kindOf(line: string): BlockKind | null {
	const text = line.trim();
	if (/^\*Why:\*/.test(text)) return "why";
	if (/^\*Example:\*/.test(text)) return "example";
	if (/^\*See also:\*/.test(text)) return "pointer";
	if (/^\|/.test(text)) return "row";
	if (/^>/.test(text)) return "quote";
	if (/^(-|\d+\.) /.test(text)) return "bullet";
	return null;
}

function inSection(block: Block, section: readonly string[]): boolean {
	const start = block.path.length - section.length;
	return start >= 0 && section.every((heading, index) => block.path[start + index] === heading);
}

function blocksOf(file: string, source: readonly string[]): Block[] {
	const blocks: Block[] = [];
	const path: string[] = [];
	let open: { kind: BlockKind; line: number; lines: string[] } | null = null;

	const close = () => {
		if (!open) return;
		const inContext = path.some((heading) => heading === "Context" || heading === "About");
		const unbound = open.kind === "why" || open.kind === "pointer";
		const starts: number[] = [];
		let text = "";
		for (const line of open.lines.map(normalise)) {
			if (text && line) text += " ";
			starts.push(text.length);
			text += line;
		}
		blocks.push({ file, path: path.filter(Boolean), kind: open.kind, text, binding: !inContext && !unbound, line: open.line, starts });
		open = null;
	};

	for (const [at, line] of source.entries()) {
		const heading = headingIn(line);
		if (heading) {
			close();
			path.length = heading.depth - 1;
			path[heading.depth - 1] = heading.text;
			continue;
		}
		if (line.trim() === "") {
			close();
			continue;
		}
		const kind = kindOf(line);
		const text = kind === "quote" ? line.trim().replace(/^>\s?/, "") : line.trim().replace(/^(-|\d+\.) /, "");
		if (kind && !(kind === "quote" && open?.kind === "quote")) {
			close();
			open = { kind, line: at + 1, lines: [text] };
			continue;
		}
		if (!open) open = { kind: "text", line: at + 1, lines: [] };
		open.lines.push(text);
	}
	close();
	return blocks;
}
