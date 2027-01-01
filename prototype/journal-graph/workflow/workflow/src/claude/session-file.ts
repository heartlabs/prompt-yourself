/**
 * SPEC: harness.md, Persistence. What one Claude session holds in each scope, for the next start of
 * Claude Code. It lies outside the conversation, so a rewind does not move it.
 */

import { closeSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeSync } from "node:fs";
import { dirname, join } from "node:path";
import { message } from "../artifacts/stored-iteration.ts";
import type { Place, SessionState } from "../harness/session.ts";
import { SCOPES } from "../workflow/scopes.ts";
import { isState } from "../workflow/states.ts";

const VERSION = 1;

export interface SessionRecord {
	state: SessionState;
	/** The last row of the conversation when the latest event was accepted; null when there was none. */
	marker: string | null;
}

export function sessionFile(dataDir: string, sessionId: string): string {
	return join(dataDir, "sessions", `${sessionId}.json`);
}

/** Null for a session without a record, which is a new one. Throws on a record nobody can interpret. */
export function readSession(file: string): SessionRecord | null {
	let raw: string;
	try {
		raw = readFileSync(file, "utf8");
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
		throw new Error(`the session's state in ${file} cannot be read: ${message(error)}`);
	}
	try {
		const data = JSON.parse(raw) as { version?: unknown; current?: unknown; places?: Record<string, unknown>; marker?: unknown };
		const current = SCOPES.find((scope) => scope === data.current);
		const places = SCOPES.map((scope) => [scope, placeOf(data.places?.[scope])] as const);
		if (data.version !== VERSION || !current || places.some(([, place]) => !place)) throw new Error("it holds no valid state");
		return {
			state: { current, places: Object.fromEntries(places) as SessionState["places"] },
			marker: typeof data.marker === "string" ? data.marker : null,
		};
	} catch (error) {
		throw new Error(`the session's state in ${file} cannot be interpreted: ${message(error)}`);
	}
}

function placeOf(value: unknown): Place | null {
	const { state, iteration } = (value ?? {}) as { state?: unknown; iteration?: unknown };
	if (!isState(state) || !(iteration === null || (Number.isInteger(iteration) && (iteration as number) > 0))) return null;
	return { state, iteration: iteration as number | null };
}

/** Atomic, and on disk before it returns. */
export function writeSession(file: string, { state, marker }: SessionRecord): void {
	mkdirSync(dirname(file), { recursive: true });
	const temporary = `${file}.${process.pid}.tmp`;
	try {
		const handle = openSync(temporary, "w");
		try {
			writeSync(handle, `${JSON.stringify({ version: VERSION, ...state, marker }, null, 2)}\n`);
			fsyncSync(handle);
		} finally {
			closeSync(handle);
		}
		renameSync(temporary, file);
	} catch (error) {
		rmSync(temporary, { force: true });
		throw error;
	}
}
