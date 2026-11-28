import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";

import type { State } from "../src/machine.ts";
import {
	clearIterationRecord,
	consumeClosed,
	consumeFocus,
	markFocus,
	markClosed,
	readIterationRecord,
	readRecordFile,
	recordConflict,
	recordPathFor,
	recordsDir,
	takeIterationRecord,
} from "../src/iteration-record.ts";

let dir: string;
let file: string;

beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), "wf-record-"));
	// <agent-dir>/sessions/<slug>, like pi lays it out.
	const sessionDir = join(dir, "agent", "sessions", "--repo--");
	file = recordPathFor(sessionDir, "project");
});

afterEach(() => {
	rmSync(dir, { recursive: true, force: true });
});

describe("paths", () => {
	test("records live beside sessions, one file per scope", () => {
		const sessionDir = join(dir, "agent", "sessions", "--repo--");
		assert.equal(recordsDir(sessionDir), join(dir, "agent", "workflow"));
		assert.equal(file, join(dir, "agent", "workflow", "--repo--.project.json"));
		assert.equal(
			recordPathFor(sessionDir, "workflow"),
			join(dir, "agent", "workflow", "--repo--.workflow.json"),
		);
	});

	test("the two scopes' files never hold each other's iteration", () => {
		const other = recordPathFor(join(dir, "agent", "sessions", "--repo--"), "workflow");
		takeIterationRecord(file, "A", "/a.jsonl", "S2", 1);
		takeIterationRecord(other, "A", "/a.jsonl", "S2", 1);
		clearIterationRecord(file, "A");

		assert.equal(readIterationRecord(file), null);
		assert.equal(readIterationRecord(other)?.iterationId, 1, "the other scope is untouched");
		assert.equal(readRecordFile(other).lastIterationId, 1);
		assert.notEqual(file, other);
	});
});

describe("taking the iteration record", () => {
	test("first session takes it, second is blocked and told who owns it", () => {
		const first = takeIterationRecord(file, "A", "/sessions/a.jsonl", "S2", 1);
		assert.equal(first.ok, true);

		const second = takeIterationRecord(file, "B", "/sessions/b.jsonl", "S2", 1);
		assert.equal(second.ok, false);
		if (!second.ok) {
			assert.equal(second.holder.sessionId, "A");
			assert.equal(second.holder.state, "S2");
		}
	});

	test("re-taking your own record refreshes it", () => {
		takeIterationRecord(file, "A", "/a.jsonl", "S2", 1);
		const again = takeIterationRecord(file, "A", "/a.jsonl", "S3", 1);
		assert.equal(again.ok, true);
		assert.equal(readIterationRecord(file)?.state, "S3");
	});

	test("clearing only works for the owner", () => {
		takeIterationRecord(file, "A", "/a.jsonl", "S3", 1);
		clearIterationRecord(file, "B");
		assert.equal(readIterationRecord(file)?.sessionId, "A");
		clearIterationRecord(file, "A");
		assert.equal(readIterationRecord(file), null);
	});

	test("closing backstage clears the record and leaves a tombstone", () => {
		takeIterationRecord(file, "A", "/a.jsonl", "S6", 4);
		markClosed(file, "A");
		assert.equal(readIterationRecord(file), null);
		assert.equal(consumeClosed(file, "A"), true);
		assert.equal(consumeClosed(file, "A"), false, "tombstone is consumed once");
	});

	test("state lands on disk and survives a re-read", () => {
		takeIterationRecord(file, "A", "/a.jsonl", "S4", 2);
		const raw = JSON.parse(readFileSync(file, "utf8")) as { iteration: { state: string } };
		assert.equal(raw.iteration.state, "S4");
	});

	test("a corrupt file does not block anyone", () => {
		const path = join(dir, "agent", "workflow", "--repo--.json");
		mkdirSync(join(dir, "agent", "workflow"), { recursive: true });
		writeFileSync(path, "{not json", "utf8");
		assert.deepEqual(readRecordFile(path).iteration, null);
		assert.equal(takeIterationRecord(path, "A", "/a.jsonl", "S2", 1).ok, true);
	});

	test("a record that names no iteration is not a record", () => {
		mkdirSync(join(dir, "agent", "workflow"), { recursive: true });
		writeFileSync(
			file,
			JSON.stringify({
				version: 3,
				iteration: { sessionId: "A", sessionPath: "/a.jsonl", state: "S3", iterationId: null },
				lastIterationId: 4,
				closed: {},
			}),
			"utf8",
		);
		assert.equal(readIterationRecord(file), null, "the record exists only while an iteration is open");
		assert.equal(readRecordFile(file).lastIterationId, 4, "the id counter survives");
	});
});

describe("repair detection", () => {
	test("missing record is not a conflict", () => {
		assert.equal(recordConflict(null, "A", "S3"), false);
	});

	const record = (state: string) => ({
		sessionId: "A",
		sessionPath: "/a",
		state: state as State,
		iterationId: 1,
		startedAt: "",
		updatedAt: "",
	});

	test("another session owning conflicts only where the state proves an iteration", () => {
		const holder = { ...record("S3"), sessionId: "B", sessionPath: "/b" };
		for (const state of ["S2", "S3"] as const) {
			assert.equal(recordConflict(holder, "A", state), true, state);
		}
		// Everywhere else a session with no record may be a quick pass, so a record that
		// is not ours is none of our business.
		for (const state of ["IDLE", "S1", "S4", "S5", "S6", "S7"] as const) {
			assert.equal(recordConflict(holder, "A", state), false, state);
		}
	});

	test("a record may name S1–S6, nothing else", () => {
		for (const state of ["S1", "S2", "S3", "S4", "S5", "S6"]) {
			assert.equal(recordConflict(record(state), "A", "S3"), false, state);
		}
		// S8 is repair mode and can hold no iteration, so a record naming it is a bug.
		for (const state of ["S7", "S8", "IDLE"] as const) {
			assert.equal(recordConflict(record(state), "A", state), true, state);
		}
	});
});

describe("focus", () => {
	test("a switch asks the target session to make this scope current, once", () => {
		assert.equal(consumeFocus(file, "A"), false, "nothing marked yet");
		markFocus(file, "A");
		assert.equal(consumeFocus(file, "A"), true);
		assert.equal(consumeFocus(file, "A"), false, "consumed");
		// The mark is per session: another session is not affected.
		markFocus(file, "A");
		assert.equal(consumeFocus(file, "B"), false);
	});

	test("a file written before focus existed reads as having none", () => {
		mkdirSync(join(dir, "agent", "workflow"), { recursive: true });
		writeFileSync(file, JSON.stringify({ version: 3, iteration: null, lastIterationId: 2, closed: {} }));
		assert.deepEqual(readRecordFile(file).focus, {});
		assert.equal(consumeFocus(file, "A"), false);
	});
});
