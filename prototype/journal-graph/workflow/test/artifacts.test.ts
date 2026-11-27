import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";

import { clearIterationRecord, readIterationRecord, readRecordFile, takeIterationRecord } from "../src/iteration-record.ts";
import {
	archivePath,
	archivedIds,
	markPlan,
	nextIterationId,
	planHeading,
	planState,
	startIteration,
} from "../src/artifacts.ts";

const TEMPLATE = "Skeleton.\n\n## Steps\n\n## Verification\n";

let root: string;
let recordFile: string;
let planFile: string;
let templateFile: string;
let archiveDir: string;

beforeEach(() => {
	root = mkdtempSync(join(tmpdir(), "wf-artifacts-"));
	mkdirSync(join(root, "workflow", "templates"), { recursive: true });
	recordFile = join(root, "agent", "workflow", "--repo--.json");
	planFile = join(root, "PLAN.md");
	templateFile = join(root, "workflow", "templates", "PLAN.md");
	archiveDir = join(root, "archive");
	writeFileSync(templateFile, TEMPLATE, "utf8");
});

afterEach(() => {
	rmSync(root, { recursive: true, force: true });
});

function start(overrides: Partial<Parameters<typeof startIteration>[0]> = {}) {
	return startIteration({
		recordFile,
		planFile,
		templateFile,
		archiveDir,
		sessionId: "A",
		sessionPath: "/a.jsonl",
		state: "S2",
		...overrides,
	});
}

function planFor(iterationId: number, body: string): string {
	return `${planHeading(iterationId)}\n\n${body}`;
}

describe("reading the plan", () => {
	test("missing, empty, template and plan are distinguishable", () => {
		assert.equal(planState(planFile, TEMPLATE), "missing");
		writeFileSync(planFile, "", "utf8");
		assert.equal(planState(planFile, TEMPLATE), "empty");
		writeFileSync(planFile, planFor(3, TEMPLATE), "utf8");
		assert.equal(planState(planFile, TEMPLATE), "template", "the heading does not make it a plan");
		writeFileSync(planFile, planFor(3, `${TEMPLATE}\nDo the thing.\n`), "utf8");
		assert.equal(planState(planFile, TEMPLATE), "plan");
	});
});

describe("ids", () => {
	test("the first iteration is 1", () => {
		assert.equal(nextIterationId(archiveDir, 0), 1);
	});

	test("the next id is one past the record and the archive", () => {
		assert.equal(nextIterationId(archiveDir, 4), 5);
		mkdirSync(archiveDir, { recursive: true });
		writeFileSync(archivePath(archiveDir, 9), "x", "utf8");
		writeFileSync(join(archiveDir, "PLAN-0.md"), "x", "utf8");
		writeFileSync(join(archiveDir, "notes.txt"), "x", "utf8");
		assert.deepEqual(archivedIds(archiveDir).sort((a, b) => a - b), [0, 9]);
		assert.equal(nextIterationId(archiveDir, 4), 10, "a lost record cannot collide");
	});

	test("a plan heading raises the next id even without a record file", () => {
		assert.equal(nextIterationId(archiveDir, 0, 5), 6);
		assert.equal(nextIterationId(archiveDir, 4, 5), 6);
		assert.equal(nextIterationId(archiveDir, 9, 5), 10);
	});
});

describe("starting an iteration", () => {
	test("writes the template, takes the record and allocates the id", () => {
		const result = start();
		assert.deepEqual(result, { ok: true, iterationId: 1 });
		assert.equal(readFileSync(planFile, "utf8"), `${planHeading(1)}\n\n${TEMPLATE}`);
		const record = readIterationRecord(recordFile);
		assert.equal(record?.sessionId, "A");
		assert.equal(record?.iterationId, 1);
		assert.equal(readRecordFile(recordFile).lastIterationId, 1);
	});

	test("moves the previous plan to the archive, named by its own heading", () => {
		mkdirSync(archiveDir, { recursive: true });
		writeFileSync(archivePath(archiveDir, 3), "old", "utf8");
		// Iteration 4 ran and ended: its id is remembered, its plan is still on disk.
		takeIterationRecord(recordFile, "A", "/a.jsonl", "S6", 4);
		clearIterationRecord(recordFile, "A");
		writeFileSync(planFile, planFor(4, "iteration four's plan\n"), "utf8");

		const result = start();
		assert.deepEqual(result, { ok: true, iterationId: 5 });
		assert.equal(readFileSync(archivePath(archiveDir, 4), "utf8"), planFor(4, "iteration four's plan\n"));
		assert.equal(readFileSync(planFile, "utf8"), `${planHeading(5)}\n\n${TEMPLATE}`);
	});

	test("a lost record file does not reuse the id in the plan heading", () => {
		writeFileSync(planFile, planFor(5, "iteration five's plan\n"), "utf8");
		const result = start();
		assert.deepEqual(result, { ok: true, iterationId: 6 });
		assert.equal(readFileSync(archivePath(archiveDir, 5), "utf8"), planFor(5, "iteration five's plan\n"));
		assert.equal(readFileSync(planFile, "utf8"), `${planHeading(6)}\n\n${TEMPLATE}`);
	});

	test("a rework round trip writes nothing and keeps the id", () => {
		start();
		writeFileSync(planFile, planFor(1, "the plan\n"), "utf8");

		const again = start();
		assert.deepEqual(again, { ok: true, iterationId: 1 });
		assert.equal(readFileSync(planFile, "utf8"), planFor(1, "the plan\n"), "the plan is untouched");
	});

	test("a plan that is still the template is not archived", () => {
		start();
		const second = start();
		assert.deepEqual(second, { ok: true, iterationId: 1 }, "still the same iteration");
		assert.deepEqual(archivedIds(archiveDir), []);
	});

	test("somebody else owns the iteration", () => {
		takeIterationRecord(recordFile, "B", "/b.jsonl", "S2", 7);
		const result = start();
		assert.equal(result.ok, false);
		if (!result.ok && result.reason === "held") assert.equal(result.holder.sessionId, "B");
		else assert.fail(`expected held, got ${JSON.stringify(result)}`);
	});

	test("an archive target that is already taken is not overwritten", () => {
		mkdirSync(archiveDir, { recursive: true });
		writeFileSync(archivePath(archiveDir, 5), "already here", "utf8");
		writeFileSync(planFile, planFor(5, "iteration five\n"), "utf8");

		const result = start();
		assert.equal(result.ok, false);
		if (!result.ok && result.reason === "archive-exists") {
			assert.equal(result.path, archivePath(archiveDir, 5));
		} else assert.fail(`expected archive-exists, got ${JSON.stringify(result)}`);
		assert.equal(readFileSync(archivePath(archiveDir, 5), "utf8"), "already here");
	});

	test("a missing template fails instead of writing an empty plan", () => {
		rmSync(templateFile);
		const result = start();
		assert.equal(result.ok, false);
		if (!result.ok) assert.equal(result.reason, "failed");
		assert.equal(readIterationRecord(recordFile), null, "no record is written for an iteration that did not start");
	});
});

describe("marking the plan", () => {
	test("a completed iteration gets one line right below the heading", () => {
		start();
		writeFileSync(planFile, planFor(1, "did things\n"), "utf8");
		markPlan(planFile, templateFile, "completed", 1, new Date("2025-11-27T10:00:00Z"));
		assert.equal(
			readFileSync(planFile, "utf8"),
			`${planHeading(1)}\n\n> completed 2025-11-27\n\ndid things\n`,
		);
	});

	test("an aborted iteration is marked aborted", () => {
		start();
		writeFileSync(planFile, planFor(1, "half done\n"), "utf8");
		markPlan(planFile, templateFile, "aborted", 1, new Date("2025-11-27T10:00:00Z"));
		assert.match(readFileSync(planFile, "utf8"), /> aborted 2025-11-27/);
	});

	test("a missing, empty or template-only plan is not marked", () => {
		markPlan(planFile, templateFile, "completed", 1);
		assert.throws(() => readFileSync(planFile, "utf8"));
		writeFileSync(planFile, "", "utf8");
		markPlan(planFile, templateFile, "completed", 1);
		assert.equal(readFileSync(planFile, "utf8"), "");
		writeFileSync(planFile, planFor(1, TEMPLATE), "utf8");
		markPlan(planFile, templateFile, "completed", 1);
		assert.equal(readFileSync(planFile, "utf8"), planFor(1, TEMPLATE));
	});

	test("only the plan of the ending iteration is marked", () => {
		start();
		writeFileSync(planFile, planFor(1, "somebody else's plan\n"), "utf8");
		markPlan(planFile, templateFile, "completed", null);
		assert.equal(readFileSync(planFile, "utf8"), planFor(1, "somebody else's plan\n"));
		markPlan(planFile, templateFile, "completed", 2);
		assert.equal(readFileSync(planFile, "utf8"), planFor(1, "somebody else's plan\n"));
		markPlan(planFile, templateFile, "completed", 1);
		assert.match(readFileSync(planFile, "utf8"), /> completed/);
	});
});
