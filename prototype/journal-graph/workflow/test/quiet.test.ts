import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { isForeignContextWarning } from "../src/quiet.ts";

const CWD = "/Users/me/dev/repo";

describe("context-file warning filter", () => {
	const warning = (path: string) => `Warning: Could not read ${path}: Error: EPERM: operation not permitted`;

	test("silences warnings for files outside the project", () => {
		assert.equal(isForeignContextWarning(warning("/Users/me/dev/AGENTS.md"), CWD), true);
		assert.equal(isForeignContextWarning(warning("/Users/me/AGENTS.md"), CWD), true);
		assert.equal(isForeignContextWarning(warning("/etc/AGENTS.md"), CWD), true);
	});

	test("keeps warnings for files inside the project", () => {
		assert.equal(isForeignContextWarning(warning(`${CWD}/AGENTS.md`), CWD), false);
		assert.equal(isForeignContextWarning(warning(CWD), CWD), false);
	});

	test("ignores ANSI colour codes around the message", () => {
		const coloured = `\u001b[33m${warning("/Users/me/dev/AGENTS.md")}\u001b[39m`;
		assert.equal(isForeignContextWarning(coloured, CWD), true);
	});

	test("ignores everything else", () => {
		assert.equal(isForeignContextWarning("Warning: something else", CWD), false);
		assert.equal(isForeignContextWarning("Error: boom", CWD), false);
		assert.equal(isForeignContextWarning("", CWD), false);
		assert.equal(
			isForeignContextWarning("Warning: Could not read credentials: Error: nope", CWD),
			false,
			"non-path messages are left alone",
		);
	});
});
