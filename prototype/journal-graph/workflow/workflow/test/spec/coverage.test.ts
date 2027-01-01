/** SPEC: spec.md rule 22. Every binding sentence of the specs has a test or a code construct that names it. */

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { PLUGIN_ROOT } from "../support/project.ts";
import { plainTest } from "../support/spec-test.ts";

plainTest("every binding sentence and table row is quoted by a test or a code construct: npm run spec-coverage", () => {
	const { status, stdout, stderr } = spawnSync(process.execPath, [join(PLUGIN_ROOT, "tools/spec-coverage.ts")], { encoding: "utf8", cwd: PLUGIN_ROOT });
	assert.equal(status, 0, stdout + stderr);
});
