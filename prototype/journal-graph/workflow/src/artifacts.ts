/**
 * The iteration's artifacts on disk: `PLAN.md`, its template and `archive/`.
 *
 * SPEC: ../../README.md → Artifacts, Ending an iteration, Coordination
 *
 * Nothing here decides *when* an iteration starts or ends — `machine.ts` does.
 * This module owns the one place the plugin writes `PLAN.md` and the archive, and
 * it does so inside the same record lock that starts the iteration, so two
 * sessions can never see half of it.
 */

import {
	existsSync,
	mkdirSync,
	readFileSync,
	readdirSync,
	renameSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { readRecordFile, withRecordLock, writeRecordFile, type IterationRecord } from "./iteration-record.ts";
import type { State } from "./machine.ts";

export const PLAN_FILE = "PLAN.md";
export const ARCHIVE_DIR = "archive";
export const TEMPLATE_FILE = join("workflow", "templates", "PLAN.md");

/** The workbench of a spike iteration. SPEC: ../specs/spike-iterations.md */
export const SCRATCH_DIR = "spike-scratch";

/**
 * Remove a scope's spike scratch folder. Called only where an iteration ends, so a paused
 * iteration keeps its workbench. A missing folder is the normal case. It never throws: cleanup
 * may not break a state transition, and a leftover folder is a nuisance, not a defect.
 */
export function clearScratch(scopeRoot: string): void {
	try {
		rmSync(join(scopeRoot, SCRATCH_DIR), { recursive: true, force: true });
	} catch {
		// best effort by definition
	}
}

/** The one line the plugin writes above the template. */
export function planHeading(iterationId: number): string {
	return `# Plan — iteration ${iterationId}`;
}

const HEADING = /^# Plan — iteration (\d+)[ \t]*\n?/;
const ARCHIVE_NAME = /^PLAN-(\d+)\.md$/;

function readText(file: string): string | null {
	try {
		return readFileSync(file, "utf8");
	} catch {
		return null;
	}
}

/** The plan without the heading the plugin wrote, so a template stays recognisable. */
function body(text: string): string {
	return text.replace(HEADING, "").trim();
}

function reason(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

export type PlanState = "missing" | "empty" | "template" | "plan";

/** Whether `PLAN.md` holds something worth archiving. */
export function planState(planFile: string, templateText: string): PlanState {
	const text = readText(planFile);
	if (text === null) return "missing";
	const content = body(text);
	if (content === "") return "empty";
	if (content === templateText.trim()) return "template";
	return "plan";
}

/** The iteration id written in the plan's heading, when there is one. */
export function planIterationId(text: string): number | null {
	const match = HEADING.exec(text);
	return match ? Number(match[1]) : null;
}

/** The iteration id in a plan file's heading, if the file has one. */
export function planFileIterationId(planFile: string): number | null {
	const text = readText(planFile);
	return text === null ? null : planIterationId(text);
}

/** Iteration ids already present in the archive. */
export function archivedIds(archiveDir: string): number[] {
	let names: string[];
	try {
		names = readdirSync(archiveDir);
	} catch {
		return [];
	}
	return names.flatMap((name) => {
		const match = ARCHIVE_NAME.exec(name);
		return match ? [Number(match[1])] : [];
	});
}

/**
 * The next id: one past everything the iteration record remembers, the archive
 * shows, and the plan heading carries, so a lost record cannot collide with a
 * plan that is already on disk or archived.
 */
export function nextIterationId(archiveDir: string, lastIterationId: number, planId: number | null = null): number {
	return Math.max(lastIterationId, ...archivedIds(archiveDir), planId ?? 0, 0) + 1;
}

export function archivePath(archiveDir: string, iterationId: number): string {
	return join(archiveDir, `PLAN-${iterationId}.md`);
}

export type StartResult =
	| { ok: true; iterationId: number }
	| { ok: false; reason: "held"; holder: IterationRecord }
	| { ok: false; reason: "archive-exists" | "failed"; path: string; message: string };

export interface StartInput {
	recordFile: string;
	planFile: string;
	templateFile: string;
	archiveDir: string;
	sessionId: string;
	sessionPath: string;
	state: State;
}

/**
 * End the previous iteration's plan, then take the iteration record and start the
 * next one: archive `PLAN.md` under the id it was written for, write the template,
 * allocate the id. One locked transaction, and the only code that writes `PLAN.md`.
 *
 * Re-entering `S2` while this session already owns an iteration is a rework: the
 * state is refreshed and nothing on disk moves.
 */
export function startIteration(input: StartInput): StartResult {
	const template = readText(input.templateFile);
	if (template === null) {
		return {
			ok: false,
			reason: "failed",
			path: input.templateFile,
			message: "the plan template is missing",
		};
	}

	return withRecordLock(input.recordFile, () => {
		const data = readRecordFile(input.recordFile);
		if (data.iteration && data.iteration.sessionId !== input.sessionId) {
			return { ok: false, reason: "held", holder: data.iteration } as const;
		}
		const mine = data.iteration && data.iteration.sessionId === input.sessionId ? data.iteration : null;
		if (mine) {
			data.iteration = { ...mine, state: input.state, updatedAt: new Date().toISOString() };
			writeRecordFile(input.recordFile, data);
			return { ok: true, iterationId: mine.iterationId } as const;
		}

		const planId = planFileIterationId(input.planFile);
		const iterationId = nextIterationId(input.archiveDir, data.lastIterationId, planId);

		if (planState(input.planFile, template) === "plan") {
			const previousId = planId ?? data.lastIterationId;
			const target = archivePath(input.archiveDir, previousId);
			if (existsSync(target)) {
				return {
					ok: false,
					reason: "archive-exists",
					path: target,
					message: `iteration ${previousId}'s plan is already there`,
				} as const;
			}
			try {
				mkdirSync(input.archiveDir, { recursive: true });
				renameSync(input.planFile, target);
			} catch (error) {
				return { ok: false, reason: "failed", path: target, message: reason(error) } as const;
			}
		}

		try {
			writeFileSync(input.planFile, `${planHeading(iterationId)}\n\n${template}`, "utf8");
		} catch (error) {
			return { ok: false, reason: "failed", path: input.planFile, message: reason(error) } as const;
		}

		const now = new Date().toISOString();
		data.iteration = {
			sessionId: input.sessionId,
			sessionPath: input.sessionPath,
			state: input.state,
			iterationId,
			startedAt: now,
			updatedAt: now,
		};
		data.lastIterationId = iterationId;
		writeRecordFile(input.recordFile, data);
		return { ok: true, iterationId } as const;
	});
}

/**
 * Write the one status line an iteration leaves behind. Only the plan of *that*
 * iteration is marked — a quick pass has no plan, and a plan left over from the
 * last iteration must not be marked by someone else's ending. A missing, empty or
 * still-template `PLAN.md` stays untouched, and the missing line is what
 * "unfinished" looks like in the archive.
 */
export function markPlan(
	planFile: string,
	templateFile: string,
	status: "completed" | "aborted",
	iterationId: number | null,
	at: Date = new Date(),
): void {
	if (iterationId === null) return;
	if (planState(planFile, readText(templateFile) ?? "") !== "plan") return;
	const text = readText(planFile);
	if (text === null) return;
	if (planIterationId(text) !== iterationId) return;

	const line = `> ${status} ${at.toISOString().slice(0, 10)}`;
	const lines = text.split("\n");
	const headingAt = lines.findIndex((candidate) => candidate.startsWith("# Plan"));
	if (headingAt === -1) lines.unshift(line, "");
	else lines.splice(headingAt + 1, 0, "", line);

	try {
		writeFileSync(planFile, lines.join("\n"), "utf8");
	} catch {
		// A status line is never worth failing a transition for.
	}
}
