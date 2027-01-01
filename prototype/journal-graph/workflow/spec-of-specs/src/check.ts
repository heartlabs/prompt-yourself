/**
 * SPEC: spec-review.md, Tools. Checks the rules of `specs/spec.md` that need no judgement: 1, 8, 9 and 12.
 *
 *   npm run check-specs -- <folder>...   one line per violation; fails when there is one
 *
 * Each folder is one spec set. Text in backticks is neither a link nor a phrase, and counts as one word.
 */

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { type Block, isSeparator, lineAt, specSet } from "./spec-reader.ts";

/** Rule 2: every other file of a spec set is a requirement file. */
const REFERENCE_FILES = ["README.md", "glossary.md"];
/** A spike brief of the workflow plugin may lie in the folder, and is not part of the spec set. */
const BRIEF_SUFFIX = "-spike.md";
/** Rule 8. */
export const MOST_WORDS = 25;
/** Rule 12. */
export const ESCAPE_CLAUSES = ["if necessary", "where possible", "as appropriate", "if practicable", "ideally", "try to", "prefer"];

export interface Violation {
	file: string;
	line: number;
	rule: number;
	message: string;
}

interface Link {
	line: number;
	target: string;
}

/** The violations in one spec set, in the order of files and lines. Files are named relative to the folder. */
export function checkSpecs(folder: string): Violation[] {
	const files = readdirSync(folder)
		.filter((name) => name.endsWith(".md") && !name.endsWith(BRIEF_SUFFIX) && isFile(join(folder, name)))
		.sort();
	const requirementFiles = files.filter((file) => !REFERENCE_FILES.includes(file));
	return [
		...brokenLinks(folder, files),
		...unreachable(folder, files),
		...requirementFiles.flatMap((file) => [...longSentences(folder, file), ...strayLinks(folder, file), ...escapeClauses(folder, file)]),
	].sort((one, other) => one.file.localeCompare(other.file) || one.line - other.line || one.rule - other.rule);
}

/** Blanks out the code, and keeps every other character where it is. */
function withoutCode(text: string): string {
	return text.replace(/(`+)(?!`).+?(?<!`)\1(?!`)/g, (code) => "X".repeat(code.length));
}

/** The relative links of a file, of its headings too. */
function relativeLinks(folder: string, file: string, kept: (block: Block) => boolean = () => true): Link[] {
	const { headings, readBlocks } = specSet(folder);
	const found = (text: string, line: (offset: number) => number): Link[] =>
		[...withoutCode(text).matchAll(/(?:\]\(\s*|(?<!\S)\[[^\]]+\]:\s*)(?:<([^>]+)>|([^)\s]+))/g)]
			.map((match) => ({ line: line(match.index), target: (match[1] ?? match[2])! }))
			.filter(({ target }) => !/^([a-z][a-z\d+.-]*:|#|\/)/i.test(target));
	return [
		...headings(file).flatMap(({ line, text }) => found(text, () => line)),
		...readBlocks(file).filter(kept).flatMap((block) => found(block.text, (offset) => lineAt(block, offset))),
	];
}

/** Where a link leads, without the heading it may name. */
function fileOf(folder: string, file: string, target: string): string {
	const path = target.replace(/#.*$/, "");
	return resolve(folder, dirname(file), decoded(path));
}

/** The path as it is when its `%` encode nothing. */
function decoded(path: string): string {
	try {
		return decodeURIComponent(path);
	} catch {
		return path;
	}
}

function isFile(path: string): boolean {
	// Unlike `statSync`, `existsSync` answers for a path that cannot exist, such as one with a null byte.
	return existsSync(path) && statSync(path).isFile();
}

function brokenLinks(folder: string, files: readonly string[]): Violation[] {
	return files.flatMap((file) =>
		relativeLinks(folder, file)
			.filter(({ target }) => !isFile(fileOf(folder, file, target)))
			.map(({ line, target }) => ({ file, line, rule: 1, message: `the link leads to no file: ${target}` })),
	);
}

function unreachable(folder: string, files: readonly string[]): Violation[] {
	if (!files.includes("README.md")) return [{ file: "README.md", line: 1, rule: 1, message: "the spec set has no README.md" }];
	const reached = new Set(["README.md"]);
	// A set also visits what is added to it on the way.
	for (const file of reached) {
		for (const { target } of relativeLinks(folder, file)) {
			const name = relative(resolve(folder), fileOf(folder, file, target));
			if (files.includes(name)) reached.add(name);
		}
	}
	return files
		.filter((file) => !reached.has(file))
		.map((file) => ({ file, line: 1, rule: 1, message: "no chain of links leads here from README.md" }));
}

/** More ends of a sentence than the coverage knows, so that no two sentences are counted as one. */
function splitSentences(text: string): string[] {
	return text.split(/(?<=[.!?][)"”*_]*)\s+(?=[\p{Lu}\p{N}`*_"“([])/u).map((sentence) => sentence.trim()).filter(Boolean);
}

function longSentences(folder: string, file: string): Violation[] {
	return specSet(folder)
		.readBlocks(file)
		.filter((block) => block.kind !== "pointer" && !isSeparator(block))
		.flatMap((block) => {
			const text = withoutCode(block.text);
			let from = 0;
			return (block.kind === "row" ? text.split("|") : [text.replace(/^\*(Why|Example):\*/, "")])
				.flatMap(splitSentences)
				.flatMap((sentence) => {
					const at = text.indexOf(sentence, from);
					from = at + sentence.length;
					const words = sentence.split(" ").filter((word) => /[\p{L}\p{N}]/u.test(word)).length;
					if (words <= MOST_WORDS) return [];
					const start = block.text.slice(at, at + sentence.length).split(" ").slice(0, 6).join(" ");
					return [{ file, line: lineAt(block, at), rule: 8, message: `a sentence of ${words} words: "${start} …"` }];
				});
		});
}

function strayLinks(folder: string, file: string): Violation[] {
	const stray = relativeLinks(folder, file, (block) => block.kind !== "pointer")
		.filter(({ target }) => /\.md(#|$)/.test(target) && fileOf(folder, file, target) !== resolve(folder, file))
		.map(({ line, target }) => ({ file, line, rule: 9, message: `a link outside a pointer line: ${target}` }));
	const pointers = specSet(folder)
		.readBlocks(file)
		.filter((block) => block.kind === "pointer")
		.flatMap((block) => {
			const message = pointerFault(folder, file, block);
			return message ? [{ file, line: block.line, rule: 9, message }] : [];
		});
	return [...stray, ...pointers];
}

function pointerFault(folder: string, file: string, { text, starts }: Block): string | null {
	const [, title, target] = /^\*See also:\* \[([^\]]+)\]\((\.\.?\/[^()\s#]*\.md)\)$/.exec(text) ?? [];
	const form = "a pointer line reads `*See also:* [Title](./file.md)` and nothing else";
	if (!title || !target || starts.length > 1) return form;
	const path = fileOf(folder, file, target);
	if (dirname(path) === resolve(folder) && !/^\.\/[^/]+$/.test(target)) return form;
	// Rule 1 reports a link that leads nowhere.
	if (!isFile(path)) return null;
	const heading = /^# (.*)$/m.exec(readFileSync(path, "utf8"))?.[1]?.trim();
	return heading === title ? null : `the pointer line says "${title}", and the title of ${target} is "${heading ?? ""}"`;
}

function escapeClauses(folder: string, file: string): Violation[] {
	const phrase = new RegExp(`(?<![\\p{L}\\p{N}_-])(?:${ESCAPE_CLAUSES.join("|")})(?![\\p{L}\\p{N}_-])`, "giu");
	return specSet(folder)
		.readBlocks(file)
		.filter((block) => block.binding)
		.flatMap((block) =>
			[...withoutNamedPhrases(withoutCode(block.text)).matchAll(phrase)].map(({ 0: found, index }) => ({
				file,
				line: lineAt(block, index),
				rule: 12,
				message: `an escape clause: "${found}"`,
			})),
		);
}

/** A phrase that stands alone in italics is named, not used: rule 12 itself does so. */
function withoutNamedPhrases(text: string): string {
	return text.replace(/(?<!\*)\*([^*]+)\*(?!\*)|(?<![\p{L}\p{N}_])_([^_]+)_(?![\p{L}\p{N}_])/gu, (span, star?: string, line?: string) =>
		ESCAPE_CLAUSES.includes((star ?? line)!.toLowerCase()) ? "x".repeat(span.length) : span,
	);
}

if (import.meta.main) {
	const folders = process.argv.slice(2);
	const missing = folders.filter((folder) => !existsSync(folder) || !statSync(folder).isDirectory());
	if (folders.length === 0 || missing.length > 0) {
		console.error(missing.length > 0 ? `no folder: ${missing.join(", ")}` : "usage: check.ts <folder of a spec set>...");
		process.exit(2);
	}
	const lines = folders.flatMap((folder) =>
		checkSpecs(folder).map(({ file, line, rule, message }) => `${join(folder, file)}:${line}  rule ${rule}  ${message}`),
	);
	for (const line of lines) console.log(line);
	process.exitCode = lines.length > 0 ? 1 : 0;
}
