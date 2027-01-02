/**
 * SPEC: workflow.md, Actions. Git ignores the plan and the archive of a scope, and tracks neither.
 *
 * Git itself is asked, so an entry in any ignore file counts. A missing entry goes into the
 * `.gitignore` of the scope's root. Outside a git repository there is nothing to do.
 */

import { spawnSync } from "node:child_process";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ARCHIVE, PLAN } from "./paths.ts";

const PRIVATE = [PLAN, `${ARCHIVE}/`];

/** The plan and the archived files that git tracks, relative to the scope's root. */
export function trackedFiles(root: string): string[] {
	if (!inRepository(root)) return [];
	return git(root, ["ls-files", "-z", "--", PLAN, ARCHIVE], [0]).stdout.split("\0").filter(Boolean);
}

/** Adds what is missing to the `.gitignore` of `root`, and to `undo` the step that takes it back. */
export function ignoreArtifacts(root: string, undo: (() => void)[]): void {
	if (!inRepository(root)) return;
	const missing = notIgnored(root);
	if (missing.length === 0) return;
	const file = join(root, ".gitignore");
	const before = readIfPresent(file);
	undo.push(() => (before === null ? rmSync(file, { force: true }) : writeFileSync(file, before)));
	const separator = before && !before.endsWith("\n") ? "\n" : "";
	// At the end, because the last match in the file wins.
	writeFileSync(file, `${before ?? ""}${separator}${missing.map((path) => `/${path}\n`).join("")}`);
	const left = notIgnored(root);
	if (left.length > 0) throw new Error(`git does not ignore ${left.join(" and ")} in spite of the entries in ${file}`);
}

function notIgnored(root: string): string[] {
	return PRIVATE.filter((path) => git(root, ["check-ignore", "-q", "--", path], [0, 1]).status === 1);
}

function inRepository(root: string): boolean {
	const { status, stderr } = git(root, ["rev-parse", "--git-dir"], [0, 128]);
	if (status === 0) return true;
	if (/not a git repository/.test(stderr)) return false;
	throw new Error(`git failed: ${stderr.trim()}`);
}

/** Runs git in `root`. An exit code that is not in `expected` is an error with git's message. */
function git(root: string, args: string[], expected: number[]): { status: number; stdout: string; stderr: string } {
	const { error, status, stdout, stderr } = spawnSync("git", args, {
		cwd: root,
		encoding: "utf8",
		// The messages of git are compared, so they have to be in one language.
		env: { ...process.env, LC_ALL: "C" },
	});
	if (error) throw new Error(`git could not run: ${error.message}`);
	if (status === null || !expected.includes(status)) throw new Error(`git ${args[0]} failed: ${stderr.trim()}`);
	return { status, stdout, stderr };
}

function readIfPresent(file: string): string | null {
	try {
		return readFileSync(file, "utf8");
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
		throw error;
	}
}
