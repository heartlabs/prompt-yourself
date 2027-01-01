/**
 * SPEC: harness.md, A focused model context. The specs of a scope as text, and what has changed in them
 * since the iteration started.
 */

import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { BRIEF_SUFFIX, type ScopePaths } from "./paths.ts";

/** Each spec's path from the scope's root, and its text. */
export type SpecTexts = Record<string, string>;

/** Every spec of every spec set of a scope. A spike brief lies in the same folder and is none. */
export function readSpecs(paths: Pick<ScopePaths, "root" | "specs">): SpecTexts {
	const files = paths.specs.filter((folder) => existsSync(folder)).flatMap((folder) =>
		readdirSync(folder, { withFileTypes: true })
			.filter((entry) => !entry.isDirectory() && entry.name.endsWith(".md") && !entry.name.endsWith(BRIEF_SUFFIX))
			.map(({ name }) => join(folder, name))
			.sort(),
	);
	return Object.fromEntries(files.map((file) => [relative(paths.root, file), readFileSync(file, "utf8")]));
}

/**
 * The specs an open iteration stored when it started. An iteration from the time of one spec set per
 * scope names them without a folder; they belong to the scope's first spec set.
 */
export function storedSpecs(specs: SpecTexts, paths: Pick<ScopePaths, "root" | "specs">): SpecTexts {
	const first = relative(paths.root, paths.specs[0]!);
	return Object.fromEntries(Object.entries(specs).map(([name, text]) => [name.includes("/") ? name : `${first}/${name}`, text]));
}

/** The changes as git shows them, empty when there are none. The repository itself is not asked. */
export function specChanges(before: SpecTexts, now: SpecTexts): string {
	const folder = mkdtempSync(join(tmpdir(), "workflow-specs-"));
	try {
		for (const [side, specs] of [["before", before], ["now", now]] as const) {
			mkdirSync(join(folder, side));
			for (const [name, text] of Object.entries(specs)) {
				const file = join(folder, side, name);
				mkdirSync(dirname(file), { recursive: true });
				writeFileSync(file, text);
			}
		}
		const options = ["--no-index", "--no-ext-diff", "--no-textconv", "--no-color", "--no-renames", "--no-prefix"];
		const { error, status, stdout, stderr } = spawnSync("git", ["diff", ...options, "before", "now"], {
			cwd: folder,
			encoding: "utf8",
			maxBuffer: 64 * 1024 * 1024,
		});
		if (error) throw error;
		if (status !== 0 && status !== 1) throw new Error(`git could not compare the specs: ${stderr.trim()}`);
		return stdout.trim();
	} finally {
		rmSync(folder, { recursive: true, force: true });
	}
}
