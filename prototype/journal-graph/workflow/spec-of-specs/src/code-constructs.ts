/**
 * SPEC: spec.md rule 22. Finds the comments that name a requirement a code construct covers.
 *
 * Such a comment holds one marker per requirement, each at the start of a comment line. Its form:
 * `COVERS: door.md "The words of the requirement."`
 *
 * `door.md#Heading` names the section where several say the same. The quote runs from the first
 * to the last `"` of the marker's paragraph, so it may wrap over comment lines. The paragraph ends at
 * the next marker, at an empty comment line or with the comment.
 *
 * The comment also says which property of the design rules out every violation (rule 22). That text
 * goes above the marker or after an empty comment line; directly below the marker it would join the
 * quote when it contains a `"`. Markers are only for what a code construct may cover, so not for a
 * requirement that only the prompt carries.
 */

import ts from "typescript";
import { normalise } from "./spec-reader.ts";

export interface Marker {
	line: number;
	file: string;
	section?: string;
	words: string;
}

export interface Malformed {
	line: number;
	text: string;
}

interface CommentLine {
	line: number;
	text: string;
}

/** The comments of a source text. The parser tells them from strings, patterns and JSX text. */
function commentRanges(source: string, fileName: string): ts.CommentRange[] {
	const tree = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true);
	const found = new Map<number, ts.CommentRange>();
	const jsxTexts: ts.Node[] = [];
	const visit = (node: ts.Node): void => {
		if (ts.isJsxText(node)) {
			jsxTexts.push(node);
			return;
		}
		const children = node.getChildren(tree).filter((child) => !ts.isJSDoc(child));
		for (const child of children) visit(child);
		if (children.length > 0) return;
		const around = [...(ts.getLeadingCommentRanges(source, node.pos) ?? []), ...(ts.getTrailingCommentRanges(source, node.end) ?? [])];
		for (const range of around) found.set(range.pos, range);
	};
	visit(tree);
	return [...found.values()]
		.filter(({ pos }) => !jsxTexts.some((text) => text.pos <= pos && pos < text.end))
		.sort((one, other) => one.pos - other.pos);
}

/** Each comment as its lines without the comment signs. `//` lines below each other are one comment. */
function comments(source: string, fileName: string): CommentLine[][] {
	const found: CommentLine[][] = [];
	let previous: ts.CommentRange | null = null;
	for (const range of commentRanges(source, fileName)) {
		const first = source.slice(0, range.pos).split("\n").length;
		const isLine = range.kind === ts.SyntaxKind.SingleLineCommentTrivia;
		const raw = source.slice(range.pos, range.end);
		const body = isLine ? raw.replace(/^\/\/+/, "") : raw.replace(/^\/\*+/, "").replace(/\*+\/$/, "");
		const lines = body.split("\n").map((text, at) => ({ line: first + at, text: (at > 0 ? text.replace(/^\s*\*/, "") : text).trim() }));
		const continues =
			isLine && previous?.kind === range.kind && /^\r?\n[ \t]*$/.test(source.slice(previous.end, range.pos));
		if (continues) found.at(-1)!.push(...lines);
		else found.push(lines);
		previous = range;
	}
	return found;
}

/**
 * The markers of one source text that name one of the `specFiles`. `fileName` only decides whether the
 * text is read as TSX.
 */
export function codeConstructs(
	source: string,
	specFiles: readonly string[],
	fileName = "source.ts",
): { markers: Marker[]; malformed: Malformed[] } {
	const markers: Marker[] = [];
	const malformed: Malformed[] = [];
	for (const lines of comments(source, fileName)) {
		for (const [at, { line, text }] of lines.entries()) {
			if (!text.startsWith("COVERS:")) continue;
			const rest = lines.slice(at + 1);
			const end = rest.findIndex((next) => next.text === "" || next.text.startsWith("COVERS:"));
			const paragraph = normalise([text, ...(end < 0 ? rest : rest.slice(0, end)).map((next) => next.text)].join(" "));
			const [, file = "", section, quote = ""] = /^COVERS:\s*([^\s#"]+)(?:#([^"]+?))?\s*"(.*)"/.exec(paragraph) ?? [];
			const words = normalise(quote);
			if (specFiles.includes(file) && words) markers.push({ line, file, ...(section ? { section } : {}), words });
			else malformed.push({ line, text: paragraph });
		}
	}
	return { markers, malformed };
}
