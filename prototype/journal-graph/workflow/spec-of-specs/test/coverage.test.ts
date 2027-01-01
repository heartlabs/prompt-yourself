/** Which requirement is covered by which test or code construct, on a small project. */

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { plainTest, specTest } from "../src/spec-test.ts";
import { inFolder } from "./support/folder.ts";
import { covers, ROOT } from "./support/specs.ts";

const SRC = join(ROOT, "src");
const SPEC = "# Door\n\n## Context\n\nNothing binds here.\n\n## Rules\n\n- The door opens. The door closes.\n- The door MUST hold.\n- The list:\n\n| key | does |\n|---|---|\n| `o` | opens |\n";

/** A project whose one test quotes what `quotes` says; runs its coverage command. */
function run(quotes: string, args: string[] = [], source = ""): { status: number | null; stdout: string } {
	const files = {
		"package.json": '{ "type": "module" }',
		"specs/door.md": SPEC,
		"src/door.ts": source,
		"test/door.test.ts": [
			`import { specSet } from ${JSON.stringify(join(SRC, "spec-reader.ts"))};`,
			`import { quotesFrom, specTest } from ${JSON.stringify(join(SRC, "spec-test.ts"))};`,
			'const { covers, prompts } = quotesFrom(specSet(new URL("../specs", import.meta.url).pathname));',
			`specTest("the door", [${quotes}], () => { throw new Error("the coverage runs no test"); });`,
		].join("\n"),
		"coverage.ts": [
			`import { runCoverage } from ${JSON.stringify(join(SRC, "coverage.ts"))};`,
			`import { specSet } from ${JSON.stringify(join(SRC, "spec-reader.ts"))};`,
			// Loaded before the coverage collects, as this spec set's own command does.
			`import ${JSON.stringify(join(SRC, "spec-test.ts"))};`,
			"const root = import.meta.dirname;",
			'const project = { root, specs: specSet(`${root}/specs`), files: ["door.md"], sources: "src/**/*.ts", tests: "test/**/*.test.ts", exceptions: { "The list:": "a list" } };',
			"await runCoverage(project, process.argv.slice(2));",
		].join("\n"),
	};
	return inFolder(files, (folder) => {
		const { status, stdout, stderr } = spawnSync(process.execPath, [join(folder, "coverage.ts"), ...args], { cwd: folder, encoding: "utf8" });
		assert.equal(stderr, "");
		return { status, stdout };
	});
}

const ALL = 'covers("door.md", "The door opens. The door closes.", "The door MUST hold.", "| `o` | opens |")';

specTest(
	"the coverage lists each requirement that no test and no code construct covers",
	[covers("spec-review.md", "Except for a requirement on a spec, a tool lists each requirement that no test and no code construct covers.")],
	() => {
		const all = run(ALL);
		assert.deepEqual([all.status, all.stdout], [0, "5 of 5 binding sentences and rows are covered or excepted.\n"]);
		const some = run('covers("door.md", "The door opens.")');
		assert.equal(some.status, 1);
		for (const open of ["The door closes.", "The door MUST hold.", "| `o` | opens |"]) assert.ok(some.stdout.includes(`door.md | Rules\n  ${open}\n`), open);
		for (const fine of ["The door opens.", "Nothing binds here.", "The list:", "| key | does |"]) assert.ok(!some.stdout.includes(fine), fine);
		assert.match(some.stdout, /2 of 5 binding[^\n]*\nWhat covers a requirement: .*specs\/spec\.md, rule 22\.\n$/);
		const construct = run('covers("door.md", "The door opens. The door closes.", "| `o` | opens |")', [], '// COVERS: door.md "The door MUST hold."\n');
		assert.equal(construct.status, 0, construct.stdout);
	},
);

specTest(
	"for given words, the coverage shows each test and each code construct that covers the requirement",
	[covers("spec-review.md", "For a given requirement, a tool shows each test and each code construct that covers the requirement.")],
	() => {
		const { status, stdout } = run(ALL, ["MUST", "hold"], '\n// COVERS: door.md "The door MUST hold."\n');
		assert.deepEqual([status, stdout], [0, "door.md | Rules\n  The door MUST hold.\n    - the door\n    - code construct: src/door.ts:2\n"]);
	},
);

plainTest("a stale quote and a marker without a spec file are reported", () => {
	const stale = run(`${ALL}, covers("door.md", "The door sings.")`);
	assert.equal(stale.status, 1);
	assert.ok(stale.stdout.startsWith('door.md does not state (any more): "The door sings."\n    - the door\n'), stale.stdout);
	const unknown = run(ALL, [], '// COVERS: window.md "It opens."\n');
	assert.equal(unknown.status, 1);
	assert.match(unknown.stdout, /^src\/door\.ts:1 names no known spec file/);
});

plainTest("a test of a prompt covers no MUST", () => {
	const { status, stdout } = run('prompts("door.md", "The door opens. The door closes.", "The door MUST hold.", "| `o` | opens |")');
	assert.equal(status, 1);
	assert.match(stdout, /^door\.md \| Rules\n {2}The door MUST hold\.\n4 of 5/);
});

plainTest("every requirement of this spec set on a tool or on the agent is covered: npm run spec-coverage", () => {
	const { status, stdout, stderr } = spawnSync(process.execPath, [join(ROOT, "test/support/spec-coverage.ts")], { cwd: ROOT, encoding: "utf8" });
	assert.equal(status, 0, stdout + stderr);
});
