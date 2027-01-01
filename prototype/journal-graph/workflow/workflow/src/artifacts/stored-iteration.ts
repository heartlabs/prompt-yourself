/**
 * SPEC: harness.md, Persistence; artifacts.md, The harness's artifacts.
 *
 * The open iteration of one scope and the session that owns it: the only thing sessions share, those
 * of another harness included. One JSON file per scope. The file outlives the iteration, because it also holds the last id, so an
 * iteration id never repeats.
 */

import { closeSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeSync } from "node:fs";
import { dirname } from "node:path";
import type { SpecTexts } from "./spec-changes.ts";

/** The harnesses that share the stored iterations. */
export type HarnessId = "pi" | "claude";

export interface OpenIteration {
	/**
	 * An iteration exists as one stored record with one required number as its id, and reading refuses a
	 * record without a valid one. So an iteration with no id or with two cannot be represented. The id in
	 * the session's place, in the plan's heading and in the archive name are copies.
	 *
	 * COVERS: workflow.md "An iteration holds one id."
	 */
	id: number;
	/** The harness the owner belongs to. No other harness can open that session. */
	harness: HarnessId;
	/** The session that started the iteration owns it. */
	sessionId: string;
	/** The owner's session file; empty when its harness keeps none, or does not tell. */
	sessionPath: string;
	startedAt: string;
	/** The specs as the iteration found them. An iteration that older code started has none. */
	specs?: SpecTexts;
}

export interface Stored {
	open: OpenIteration | null;
	lastId: number;
}

/** The file exists but cannot be interpreted: a case for repair mode, never "no iteration". */
export class UnreadableIteration extends Error {}

const VERSION = 5;

export function readStored(file: string): Stored {
	let raw: string;
	try {
		raw = readFileSync(file, "utf8");
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return { open: null, lastId: 0 };
		throw new UnreadableIteration(`${file} cannot be read: ${message(error)}`);
	}
	let data: unknown;
	try {
		data = JSON.parse(raw);
	} catch (error) {
		throw new UnreadableIteration(`${file} is not valid JSON: ${message(error)}`);
	}
	if (!isObject(data)) throw new UnreadableIteration(`${file} does not hold an object`);
	const open = parseOpen(data.iteration, file);
	const lastId = data.lastIterationId ?? 0;
	if (!Number.isInteger(lastId) || (lastId as number) < 0) {
		throw new UnreadableIteration(`${file} holds no valid lastIterationId`);
	}
	return { open, lastId: Math.max(lastId as number, open?.id ?? 0) };
}

function parseOpen(value: unknown, file: string): OpenIteration | null {
	if (value === null || value === undefined) return null;
	if (
		!isObject(value) ||
		!Number.isInteger(value.iterationId) ||
		(value.iterationId as number) <= 0 ||
		typeof value.sessionId !== "string" ||
		value.sessionId === "" ||
		typeof value.sessionPath !== "string"
	) {
		throw new UnreadableIteration(`${file} holds an open iteration without a valid id or owner`);
	}
	return {
		id: value.iterationId as number,
		harness: parseHarness(value.harness, file),
		sessionId: value.sessionId,
		sessionPath: value.sessionPath,
		startedAt: typeof value.startedAt === "string" ? value.startedAt : "",
		...(value.specs === undefined ? {} : { specs: parseSpecs(value.specs, file) }),
	};
}

function parseSpecs(value: unknown, file: string): SpecTexts {
	if (!isObject(value) || Object.values(value).some((text) => typeof text !== "string")) {
		throw new UnreadableIteration(`${file} holds an open iteration with an unreadable copy of the specs`);
	}
	return value as SpecTexts;
}

/** Pi was the only harness while the file did not name one. */
function parseHarness(value: unknown, file: string): HarnessId {
	if (value === undefined) return "pi";
	if (value === "pi" || value === "claude") return value;
	throw new UnreadableIteration(`${file} holds an open iteration of an unknown harness`);
}

/** Atomic, and on disk before it returns: the open iteration survives a restart of the device. */
export function writeStored(file: string, stored: Stored): void {
	const { open, lastId } = stored;
	const data = {
		version: VERSION,
		iteration: open && {
			iterationId: open.id,
			harness: open.harness,
			sessionId: open.sessionId,
			sessionPath: open.sessionPath,
			startedAt: open.startedAt,
			specs: open.specs,
		},
		lastIterationId: lastId,
	};
	mkdirSync(dirname(file), { recursive: true });
	const temporary = `${file}.${process.pid}.tmp`;
	try {
		const handle = openSync(temporary, "w");
		try {
			writeSync(handle, `${JSON.stringify(data, null, 2)}\n`);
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

export function message(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

function isObject(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}
