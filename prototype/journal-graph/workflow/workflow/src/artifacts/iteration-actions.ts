/**
 * SPEC: workflow.md, Actions and Iterations. What starting and ending an iteration does on disk.
 *
 * Both either finish or leave the disk as it was: a step that fails takes the earlier steps back.
 * Storing the session's new state is one of the steps, handed in as `commit`. The caller hands a
 * failure to repair mode.
 */

import { closeSync, mkdirSync, openSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ignoreArtifacts, trackedFiles } from "./git-ignore.ts";
import { archivedPlan, type ScopePaths } from "./paths.ts";
import { type EndStatus, endMark, markPlan, newPlan } from "./plan.ts";
import { readSpecs } from "./spec-changes.ts";
import { archiveBriefs, clearScratch, isTaken, renameBriefs } from "./spike-cleanup.ts";
import { type HarnessId, message, type OpenIteration, readStored, writeStored } from "./stored-iteration.ts";

export type StartResult =
	| { kind: "started"; id: number }
	/** Another session was faster. */
	| { kind: "blocked"; owner: OpenIteration }
	| { kind: "failed"; cause: string };

export type EndResult = { kind: "ended" } | { kind: "failed"; cause: string };

export interface Owner {
	harness: HarnessId;
	sessionId: string;
	sessionPath: string;
}

/**
 * Creating `PLAN.md` exclusively is what decides between two sessions that start at once: the file
 * exists exactly while an iteration is open.
 */
export function startIteration(
	paths: ScopePaths,
	owner: Owner,
	now: Date,
	commit: (id: number) => unknown = () => {},
): StartResult {
	const undo: (() => void)[] = [];
	try {
		const tracked = trackedFiles(paths.root);
		if (tracked.length > 0) {
			return {
				kind: "failed",
				cause: `git tracks ${tracked.join(", ")} in ${paths.root}, so a commit could publish private details; \`git rm --cached\` stops the tracking and keeps the files`,
			};
		}
		const template = readFileSync(paths.template, "utf8");
		const plan = createExclusively(paths.plan);
		if (plan === null) {
			const holder = waitForOwner(paths.stored);
			if (holder) return { kind: "blocked", owner: holder };
			return {
				kind: "failed",
				cause: `${paths.plan} already exists although no iteration is open; the harness does not overwrite it`,
			};
		}
		undo.push(() => rmSync(paths.plan, { force: true }));
		const before = readStored(paths.stored);
		const id = nextId(paths, before.lastId);
		try {
			writeFileSync(plan, newPlan(id, template));
		} finally {
			closeSync(plan);
		}
		ignoreArtifacts(paths.root, undo);
		writeStored(paths.stored, {
			open: {
				id,
				harness: owner.harness,
				sessionId: owner.sessionId,
				sessionPath: owner.sessionPath,
				startedAt: now.toISOString(),
				specs: readSpecs(paths),
			},
			lastId: id,
		});
		undo.push(() => writeStored(paths.stored, before));
		commit(id);
		return { kind: "started", id };
	} catch (error) {
		return { kind: "failed", cause: takeBack(undo, `the iteration could not start: ${message(error)}`) };
	}
}

/**
 * Ends the open iteration `id`, which the caller has checked to be the session's own. `commit`
 * returns the step that takes it back.
 */
export function endIteration(
	paths: ScopePaths,
	id: number,
	status: EndStatus,
	now: Date,
	commit: () => () => void = () => () => {},
): EndResult {
	const undo: (() => void)[] = [];
	try {
		const { open } = readStored(paths.stored);
		const original = readFileSync(paths.plan, "utf8");
		const target = join(paths.root, archivedPlan(id));
		mkdirSync(paths.archive, { recursive: true });
		const archived = createExclusively(target);
		if (archived === null) return { kind: "failed", cause: `the archive already holds ${archivedPlan(id)}` };
		undo.push(() => rmSync(target));
		try {
			const briefs = archiveBriefs(paths, id, undo);
			writeFileSync(archived, markPlan(renameBriefs(original, briefs, paths), endMark(status, now)));
		} finally {
			closeSync(archived);
		}
		rmSync(paths.plan);
		undo.push(() => writeFileSync(paths.plan, original, { flag: "wx" }));
		writeStored(paths.stored, { open: null, lastId: id });
		undo.push(() => writeStored(paths.stored, { open, lastId: id }));
		undo.push(commit());
		// Last, because nothing brings deleted files back.
		clearScratch(paths.scratch);
		return { kind: "ended" };
	} catch (error) {
		return { kind: "failed", cause: takeBack(undo, `iteration ${id} could not end: ${message(error)}`) };
	}
}

/** One past every id the scope has used. */
export function nextId(paths: ScopePaths, lastId: number): number {
	const archived = isTaken(paths.archive) ? readdirSync(paths.archive) : [];
	const ids = archived.flatMap((name) => /^PLAN-(\d+)\.md$/.exec(name)?.[1] ?? []).map(Number);
	return Math.max(lastId, 0, ...ids) + 1;
}

function createExclusively(file: string): number | null {
	try {
		return openSync(file, "wx");
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "EEXIST") return null;
		throw error;
	}
}

/** The faster session creates the plan first and stores the iteration a moment later. */
function waitForOwner(stored: string): OpenIteration | null {
	for (let attempt = 0; attempt < 10; attempt += 1) {
		const { open } = readStored(stored);
		if (open) return open;
		Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
	}
	return null;
}

function takeBack(undo: (() => void)[], cause: string): string {
	const failures: string[] = [];
	for (const step of undo.reverse()) {
		try {
			step();
		} catch (error) {
			failures.push(message(error));
		}
	}
	return failures.length === 0 ? cause : `${cause}; taking it back failed too: ${failures.join("; ")}`;
}

