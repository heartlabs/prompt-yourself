/** SPEC: spike-iterations.md, The spike cleanup. */

import { existsSync, lstatSync, mkdirSync, readdirSync, renameSync, rmSync } from "node:fs";
import { join, relative } from "node:path";
import { ARCHIVE, BRIEF_SUFFIX, type ScopePaths } from "./paths.ts";

export interface ArchivedBrief {
	/** The folder of the brief's spec set, relative to the scope's root. */
	folder: string;
	from: string;
	to: string;
}

export function briefsIn(specs: string): string[] {
	if (!existsSync(specs)) return [];
	return readdirSync(specs)
		.filter((name) => name.endsWith(BRIEF_SUFFIX) && !lstatSync(join(specs, name)).isDirectory())
		.sort();
}

/** The brief's own name, then with the iteration id, then with a counter until it is unique. */
export function archiveName(brief: string, id: number, taken: (name: string) => boolean): string {
	if (!taken(brief)) return brief;
	const stem = brief.slice(0, -".md".length);
	let name = `${stem}-${id}.md`;
	for (let count = 2; taken(name); count += 1) name = `${stem}-${id}-${count}.md`;
	return name;
}

/** Moves every brief to the archive. `undo` collects what takes each move back. */
export function archiveBriefs(paths: ScopePaths, id: number, undo: (() => void)[]): ArchivedBrief[] {
	return paths.specs.flatMap((specs) =>
		briefsIn(specs).map((from) => {
			mkdirSync(paths.archive, { recursive: true });
			const to = archiveName(from, id, (name) => isTaken(join(paths.archive, name)));
			renameSync(join(specs, from), join(paths.archive, to));
			undo.push(() => renameSync(join(paths.archive, to), join(specs, from)));
			return { folder: relative(paths.root, specs), from, to };
		}),
	);
}

/**
 * Where the plan names an archived brief, it names the brief's new place. A path counts from the scope's
 * root or from the project root. The same name in another folder, or as a part of a longer name, is
 * another file. Without a folder, a name that two spec sets hold means the first one's brief.
 */
export function renameBriefs(plan: string, briefs: readonly ArchivedBrief[], paths: Pick<ScopePaths, "project" | "root">): string {
	const fromProject = `${relative(paths.project, paths.root)}/`.replace(/^\/$/, "");
	const roots = [`${paths.root}/`, `./${fromProject}`, fromProject, "./", ""];
	let text = plan;
	for (const [at, { folder, from, to }] of briefs.entries()) {
		const folders = roots.map((root) => literally(`${root}${folder}/`)).join("|");
		const isFirst = briefs.findIndex((brief) => brief.from === from) === at;
		// `_` can be a part of a name, or Markdown around it.
		const before = "(?<![\\p{L}\\p{N}./-]|[\\p{L}\\p{N}]_)";
		const after = "(?![\\p{L}\\p{N}-]|[_.][\\p{L}\\p{N}])";
		text = text.replace(new RegExp(`${before}(${folders})${isFirst ? "?" : ""}${literally(from)}${after}`, "gu"), (_found, named?: string) =>
			named ? `${named.slice(0, -`${folder}/`.length)}${ARCHIVE}/${to}` : to,
		);
	}
	return text;
}

function literally(text: string): string {
	return text.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
}

/** Deletes the contents and keeps the folder. A missing folder is not an error. */
export function clearScratch(scratch: string): void {
	if (!existsSync(scratch) || !lstatSync(scratch).isDirectory()) return;
	for (const name of readdirSync(scratch)) rmSync(join(scratch, name), { recursive: true, force: true });
}

/** Also true for a dangling link, which a rename would replace. */
export function isTaken(path: string): boolean {
	return lstatSync(path, { throwIfNoEntry: false }) !== undefined;
}
