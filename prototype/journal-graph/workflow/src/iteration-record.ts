/**
 * Cross-session iteration record: one workflow iteration at a time per project.
 *
 * SPEC: ../../README.md → Coordination
 *
 * Storage: `<agent-dir>/workflow/<session-slug>.json`, next to `sessions/`,
 * keyed the same way pi keys session directories.
 *
 * The iteration record names a *session*, never a process: it survives exit,
 * crash and kill, so resuming that session later continues where it stopped.
 */

import { mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync, unlinkSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { ITERATION_STATES, canOwnIteration, isState, type State } from "./machine.ts";

export interface IterationRecord {
	sessionId: string;
	sessionPath: string;
	state: State;
	/** The iteration this record is. A record exists only while an iteration is open. */
	iterationId: number;
	startedAt: string;
	updatedAt: string;
}

export interface IterationRecordFile {
	version: 3;
	iteration: IterationRecord | null;
	/** Last id handed out, kept after the iteration ends so the count continues. */
	lastIterationId: number;
	/** Sessions closed "backstage" from the S6 dialog. Consumed on next open. */
	closed: Record<string, { at: string }>;
}

const LOCK_STALE_MS = 10_000;
const LOCK_ATTEMPTS = 200;
const LOCK_WAIT_MS = 10;

export function recordsDir(sessionDir: string): string {
	return join(dirname(dirname(sessionDir)), "workflow");
}

export function recordPathFor(sessionDir: string): string {
	return join(recordsDir(sessionDir), `${basename(sessionDir)}.json`);
}

/**
 * One line per model request, written next to the iteration record, for
 * after-the-fact cache analysis. Not part of the workflow: a log, never read
 * back by the plugin.
 */
export function tracePathFor(sessionDir: string): string {
	return join(recordsDir(sessionDir), `${basename(sessionDir)}.requests.jsonl`);
}

export function emptyRecordFile(): IterationRecordFile {
	return { version: 3, iteration: null, lastIterationId: 0, closed: {} };
}

export function readRecordFile(file: string): IterationRecordFile {
	let raw: string;
	try {
		raw = readFileSync(file, "utf8");
	} catch {
		return emptyRecordFile();
	}
	try {
		const parsed = JSON.parse(raw) as Partial<IterationRecordFile>;
		const iteration = normaliseIterationRecord(parsed.iteration);
		const lastIterationId =
			typeof parsed.lastIterationId === "number" && Number.isInteger(parsed.lastIterationId) && parsed.lastIterationId > 0
				? parsed.lastIterationId
				: (iteration?.iterationId ?? 0);
		const closed =
			parsed.closed && typeof parsed.closed === "object" ? (parsed.closed as IterationRecordFile["closed"]) : {};
		return { version: 3, iteration, lastIterationId, closed };
	} catch {
		// A corrupt iteration record file must never block the human: start clean.
		return emptyRecordFile();
	}
}

export function readIterationRecord(file: string): IterationRecord | null {
	return readRecordFile(file).iteration;
}

/** Read a stored iteration record, normalising what hand edits leave out. */
function normaliseIterationRecord(value: unknown): IterationRecord | null {
	if (!value || typeof value !== "object") return null;
	const c = value as Record<string, unknown>;
	if (typeof c.sessionId !== "string" || typeof c.sessionPath !== "string") return null;
	if (typeof c.state !== "string" || !isState(c.state)) return null;
	// The record exists only while an iteration is open: without an id there is no
	// iteration behind it, so the record cannot be explained and is treated as absent.
	if (typeof c.iterationId !== "number" || !Number.isInteger(c.iterationId) || c.iterationId <= 0) {
		return null;
	}
	const startedAt =
		typeof c.startedAt === "string"
			? c.startedAt
			: typeof c.updatedAt === "string"
				? c.updatedAt
				: new Date().toISOString();
	return {
		sessionId: c.sessionId,
		sessionPath: c.sessionPath,
		state: c.state,
		iterationId: c.iterationId,
		startedAt,
		updatedAt: typeof c.updatedAt === "string" ? c.updatedAt : startedAt,
	};
}

export function writeRecordFile(file: string, data: IterationRecordFile): void {
	mkdirSync(dirname(file), { recursive: true });
	const tmp = `${file}.${process.pid}.tmp`;
	writeFileSync(tmp, `${JSON.stringify(data, null, 2)}\n`, "utf8");
	renameSync(tmp, file);
}

/** Run `fn` while holding an exclusive lock on the iteration record's directory. */
export function withRecordLock<T>(file: string, fn: () => T): T {
	mkdirSync(dirname(file), { recursive: true });
	const lockDir = `${file}.lock`;
	let held = false;
	for (let attempt = 0; attempt < LOCK_ATTEMPTS; attempt += 1) {
		try {
			mkdirSync(lockDir);
			held = true;
			break;
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
			// A process that died while holding the lock leaves it behind.
			try {
				if (Date.now() - statSync(lockDir).mtimeMs > LOCK_STALE_MS) {
					rmSync(lockDir, { recursive: true, force: true });
					continue;
				}
			} catch {
				// Lock disappeared between checks; just retry.
			}
			sleepSync(LOCK_WAIT_MS);
		}
	}
	if (!held) throw new Error(`Workflow iteration record file is locked: ${lockDir}`);
	try {
		return fn();
	} finally {
		rmSync(lockDir, { recursive: true, force: true });
	}
}

const sleepBuffer = new Int32Array(new SharedArrayBuffer(4));
function sleepSync(ms: number): void {
	Atomics.wait(sleepBuffer, 0, 0, ms);
}

export type IterationTakeResult = { ok: true; iteration: IterationRecord } | { ok: false; holder: IterationRecord };

/**
 * Take the iteration record for this session, if nobody else owns it. Re-taking a
 * record this session already owns keeps its iteration id and only refreshes the state.
 */
export function takeIterationRecord(
	file: string,
	sessionId: string,
	sessionPath: string,
	state: State,
	iterationId: number,
): IterationTakeResult {
	return withRecordLock(file, () => {
		const data = readRecordFile(file);
		if (data.iteration && data.iteration.sessionId !== sessionId) {
			return { ok: false, holder: data.iteration };
		}
		const mine = data.iteration && data.iteration.sessionId === sessionId ? data.iteration : null;
		const now = new Date().toISOString();
		const iteration: IterationRecord = {
			sessionId,
			sessionPath,
			state,
			iterationId: mine ? mine.iterationId : iterationId,
			startedAt: mine ? mine.startedAt : now,
			updatedAt: now,
		};
		data.iteration = iteration;
		writeRecordFile(file, data);
		return { ok: true, iteration };
	});
}

/** Update the state recorded on our own iteration record. Ignores records owned by others. */
export function updateIterationRecord(file: string, sessionId: string, state: State): void {
	withRecordLock(file, () => {
		const data = readRecordFile(file);
		if (!data.iteration || data.iteration.sessionId !== sessionId) return;
		data.iteration = { ...data.iteration, state, updatedAt: new Date().toISOString() };
		writeRecordFile(file, data);
	});
}

/** Clear the iteration record, but only if it is ours. The iteration id survives as `lastIterationId`. */
export function clearIterationRecord(file: string, sessionId: string): void {
	withRecordLock(file, () => {
		const data = readRecordFile(file);
		if (!data.iteration || data.iteration.sessionId !== sessionId) return;
		data.lastIterationId = data.iteration.iterationId;
		data.iteration = null;
		writeRecordFile(file, data);
	});
}

/** Mark a session as closed backstage. It lands in IDLE when it is next opened. */
export function markClosed(file: string, sessionId: string): void {
	withRecordLock(file, () => {
		const data = readRecordFile(file);
		if (data.iteration && data.iteration.sessionId === sessionId) {
			data.lastIterationId = data.iteration.iterationId;
			data.iteration = null;
		}
		data.closed[sessionId] = { at: new Date().toISOString() };
		writeRecordFile(file, data);
	});
}

/** True if this session was closed backstage. Consumes the mark. */
export function consumeClosed(file: string, sessionId: string): boolean {
	return withRecordLock(file, () => {
		const data = readRecordFile(file);
		if (!data.closed[sessionId]) return false;
		delete data.closed[sessionId];
		writeRecordFile(file, data);
		return true;
	});
}

/**
 * Repair condition: the iteration record and the sessions cannot both be right.
 *
 * A record names an iteration, so a session holding no record is simply in none —
 * that is not a conflict, and in `S4`–`S6` it is a quick pass. A *foreign* record
 * only conflicts where the state itself proves this session has an iteration.
 */
export function recordConflict(iteration: IterationRecord | null, sessionId: string, state: State): boolean {
	if (!iteration) return false;
	if (iteration.sessionId !== sessionId) return ITERATION_STATES.includes(state);
	return !canOwnIteration(iteration.state);
}

/** Remove the file entirely — used by tests and by hand. */
export function removeRecordFile(file: string): void {
	try {
		unlinkSync(file);
	} catch {
		// already gone
	}
}
