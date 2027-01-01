/**
 * SPEC: pi-plugin.md, Where the stored data lives. One entry in pi's session file holds what the
 * session keeps across a restart. The file is append-only, so every change adds the whole entry
 * again and the newest one counts, whichever branch of the conversation it is on.
 */

import { closeSync, fstatSync, openSync, readSync } from "node:fs";
import { newSession, type SessionState } from "../harness/session.ts";
import { SCOPES } from "../workflow/scopes.ts";
import { isState } from "../workflow/states.ts";

export const SESSION_ENTRY = "workflow-session";

/** What this module reads of an entry of pi's session file. */
export interface FileEntry {
	type: string;
	customType?: string;
	data?: unknown;
}

export interface SessionEntry extends SessionState {
	sessionId: string;
	/** The tools the human configured, before the workflow governed any. */
	tools: string[];
}

export interface Restored {
	/** Null when the file holds no state of this session. */
	session: SessionState | null;
	/** Null when the file does not tell. A fork brings the tools along, though not the state. */
	tools: string[] | null;
	/** Set when the newest entry cannot be interpreted. */
	problem: string | null;
}

export function restore(entries: readonly FileEntry[], sessionId: string): Restored {
	const newest = entries.findLast((entry) => entry.type === "custom" && entry.customType === SESSION_ENTRY);
	if (!newest) return { session: null, tools: null, problem: null };
	const data = parse(newest.data);
	if (!data) return { session: null, tools: null, problem: "the session's stored state cannot be interpreted" };
	if (data.sessionId !== sessionId) return { session: null, tools: data.tools, problem: null };
	return { session: { current: data.current, places: data.places }, tools: data.tools, problem: null };
}

function parse(value: unknown): SessionEntry | null {
	const data = value as Partial<SessionEntry> | null | undefined;
	if (!data || typeof data.sessionId !== "string") return null;
	if (!Array.isArray(data.tools) || !data.tools.every((tool) => typeof tool === "string")) return null;
	if (!data.current || !SCOPES.includes(data.current) || !data.places) return null;
	const { places } = newSession();
	for (const scope of SCOPES) {
		const place = data.places[scope];
		if (!isState(place?.state)) return null;
		if (place.iteration !== null && !Number.isInteger(place.iteration)) return null;
		places[scope] = { state: place.state, iteration: place.iteration };
	}
	return { sessionId: data.sessionId, tools: data.tools, current: data.current, places };
}

/**
 * The state that stands in the session file, which another pi process may have open as well: pi does
 * not lock a session. Reads only what was appended since the last look.
 */
export class StoredState {
	private readonly file: string;
	private readonly sessionId: string;
	private read = 0;
	private newest: SessionState | null = null;

	constructor(file: string, sessionId: string) {
		this.file = file;
		this.sessionId = sessionId;
	}

	/** Null while the file is not there, or holds no state of this session. */
	look(): SessionState | null {
		for (const line of this.appended()) {
			if (!line.includes(SESSION_ENTRY)) continue;
			const entry = parseLine(line) as FileEntry | null;
			if (entry?.type !== "custom" || entry.customType !== SESSION_ENTRY) continue;
			const data = parse(entry.data);
			if (data?.sessionId === this.sessionId) this.newest = { current: data.current, places: data.places };
		}
		return this.newest;
	}

	private appended(): string[] {
		let descriptor: number;
		try {
			descriptor = openSync(this.file, "r");
		} catch {
			return [];
		}
		try {
			const { size } = fstatSync(descriptor);
			if (size < this.read) this.read = 0;
			const bytes = Buffer.alloc(size - this.read);
			readSync(descriptor, bytes, 0, bytes.length, this.read);
			// A line another process is still writing waits for the next look.
			const complete = bytes.lastIndexOf(10) + 1;
			this.read += complete;
			return bytes.toString("utf8", 0, complete).split("\n");
		} finally {
			closeSync(descriptor);
		}
	}
}

/** Whether the file is pi's file of this session. pi opens an empty session for a missing file. */
export function holdsSession(file: string, sessionId: string): boolean {
	let descriptor: number;
	try {
		descriptor = openSync(file, "r");
	} catch {
		return false;
	}
	try {
		const bytes = Buffer.alloc(16_384);
		const count = readSync(descriptor, bytes, 0, bytes.length, 0);
		const header = parseLine(bytes.toString("utf8", 0, count).split("\n")[0]!) as { type?: string; id?: string } | null;
		return header?.type === "session" && header.id === sessionId;
	} catch {
		return false;
	} finally {
		closeSync(descriptor);
	}
}

function parseLine(line: string): unknown {
	try {
		return JSON.parse(line);
	} catch {
		return null;
	}
}
