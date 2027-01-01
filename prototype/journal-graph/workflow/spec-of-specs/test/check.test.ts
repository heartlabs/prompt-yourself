/** The mechanical check, on small spec sets. */

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { symlinkSync } from "node:fs";
import { join } from "node:path";
import { checkSpecs, ESCAPE_CLAUSES, MOST_WORDS } from "../src/check.ts";
import { plainTest, specTest } from "../src/spec-test.ts";
import { inFolder } from "./support/folder.ts";
import { covers, ROOT, SPECS, SPECS_DIR } from "./support/specs.ts";

const README = "# Set\n\n- [a](./a.md)\n- [b](./b.md)\n";
const B = "# The other\n\nText.\n";

/** What the check says about `a.md` with this text, as `line:rule`, in a spec set without another fault. */
function faults(a: string, files: Record<string, string> = {}): string[] {
	return inFolder({ "set/README.md": README, "set/a.md": a, "set/b.md": B, ...files }, (folder) =>
		checkSpecs(join(folder, "set")).map(({ file, line, rule }) => `${file === "a.md" ? "" : `${file}:`}${line}:${rule}`),
	);
}

const words = (count: number) => `${Array.from({ length: count }, (_, at) => (at === 0 ? "One" : "word")).join(" ")}.`;

specTest(
	"the check reports the violations of rules 1, 8, 9 and 12, each at its place",
	[covers("spec-review.md", "A tool mechanically checks rules 1, 8, 9 and 12 of `spec.md` and reports each violation.")],
	() => {
		const a = `# A\n\n## Rules\n\n[b](./b.md) and [c](./c.md)\n\n- Short.\n  ${words(26)}\n- The agent should,\n  if necessary, ask.\n`;
		assert.deepEqual(faults(a), ["5:1", "5:9", "5:9", "8:8", "10:12"]);
		assert.deepEqual(faults("# A\n\n## Rules\n\nThe agent asks.\n\n*See also:* [The other](./b.md)\n"), []);
	},
);

plainTest("rule 1: a link that leads nowhere, and a file no link leads to", () => {
	assert.deepEqual(faults("# A\n", { "set/README.md": "# Set\n\n[a](./a.md#part) [x](./gone.md) [web](https://example.org/x.md)\n" }), ["b.md:1:1", "README.md:3:1"]);
	assert.deepEqual(faults("# A\n\n*See also:* [The other](./b.md)\n", { "set/README.md": "# Set\n\n[a](./a.md)\n" }), [], "reached by way of a.md");
	assert.deepEqual(faults("# A\n\nWrite `[x](./gone.md)`, or ``a\n`[x](./gone.md)` `` so.\n"), [], "text in backticks is no link");
	assert.deepEqual(faults("# A\n", { "set/README.md": `${README}\n[img](../code/x.ts)\n`, "code/x.ts": "" }), [], "a link out of the set");
	assert.deepEqual(faults("# A\n", { "set/deep/c.md": "# C\n" }), [], "only the files directly in the folder");
	const refs = "# A\n\n[1]: https://example.org\n[2]: ./gone.md\n[3]: ./b.md\n";
	assert.deepEqual(faults(refs), ["4:1", "4:9", "5:9"], "link definitions below each other");
	assert.deepEqual(faults("# A\n\n[d](../set/)\n"), ["3:1"], "a folder is no file");
	assert.deepEqual(faults("# A\n\n[p](./100%.txt) [s](<./c d.txt>) [e](./c%20d.txt)\n", { "set/c d.txt": "" }), ["3:1"]);
	assert.deepEqual(faults("# A\n\n[x](./caf%E9.txt) [y](./a%00.txt)\n"), ["3:1", "3:1"], "an escape that names no character");
	inFolder({ "a.md": "# A\n" }, (folder) => assert.deepEqual(checkSpecs(folder).map(({ file, rule }) => [file, rule]), [["README.md", 1]]));
});

plainTest("a spike brief in the folder is not checked, and a link may lead to it", () => {
	const brief = `# Brief\n\n${words(MOST_WORDS + 1)} Ideally, [x](./gone.md).\n`;
	assert.deepEqual(faults("# A\n", { "set/edge-spike.md": brief }), []);
	assert.deepEqual(faults("# A\n", { "set/edge-spike.md": brief, "set/README.md": `${README}- [edge](./edge-spike.md)\n` }), []);
});

plainTest("rule 8: more than 25 words in one sentence, in a requirement file", () => {
	const limit = words(MOST_WORDS);
	const over = words(MOST_WORDS + 1);
	assert.deepEqual(faults(`# A\n\n## Context\n\n${limit} ${limit}\n\n${over}\n`), ["7:8"], "a context counts too");
	assert.deepEqual(faults(`# A\n\n- Rule.\n  *Why:* ${limit}\n- Rule.\n  *Why:* ${over}\n`), ["6:8"], "the label is no word");
	assert.deepEqual(faults(`# A\n\n| ${limit} | ${limit} |\n|---|---|\n| x | ${over} |\n`), ["5:8"], "each cell for itself");
	assert.deepEqual(faults(`# A\n\n${limit.slice(0, -1)} — \`a b c\`.\n`), ["3:8"], "a dash is no word, and code is one");
	assert.deepEqual(faults(`# A\n\n${words(24).slice(0, -1)} — \`a b c\`.\n`), []);
	assert.deepEqual(faults("# A\n", { "set/README.md": `${README}\n${over}\n`, "set/glossary.md": over, "set/b.md": "# B\n\n*See also:* [G](./glossary.md)\n" }), ["b.md:3:9"], "no reference file");
	const half = words(14);
	for (const text of [`${half} \`x\` ${half}`, `${half} (${half})`, `"${half}" ${half}`, `**${half}** ${half}`, `${half} 14 ${half}`]) {
		assert.deepEqual(faults(`# A\n\n${text}\n`), [], text);
	}
});

plainTest("rule 9: a link outside a pointer line, and a pointer line of another form", () => {
	const other = { "other/c.md": "# Third\n" };
	assert.deepEqual(faults("# A\n\n*See also:* [Third](../other/c.md)\n", other), [], "a target in another spec set");
	assert.deepEqual(faults("# A\n\nSee [code](../other/x.ts), [web](https://example.org/x.md) and [above](#a).\n", { "other/x.ts": "" }), [], "no spec");
	for (const line of [
		"See [The other](./b.md).",
		"- *See also:* [The other](./b.md)",
		"*See also:* [b](./b.md)",
		"*See also:* [The other](b.md)",
		"*See also:* [The other](../set/b.md)",
		"*See also:* [The other](./b.md).",
		"*See also:* [The other](./b.md)\nand more",
		"*See also:* The other",
		"### About [b](./b.md)",
	]) assert.deepEqual(faults(`# A\n\n${line}\n`), ["3:9"], line);
});

plainTest("rule 12: an escape clause in a requirement section", () => {
	for (const clause of ESCAPE_CLAUSES) {
		assert.deepEqual(faults(`# A\n\n- Ask, ${clause} again.\n`), ["3:12"], clause);
		assert.deepEqual(faults(`# A\n\n## Context\n\nAsk, ${clause} again.\n`), [], clause);
	}
	assert.deepEqual(faults("# A\n\nAsk where\npossible. Ideally, ask.\n"), ["3:12", "4:12"], "over a line break, and at the start of a sentence");
	assert.deepEqual(faults("# A\n\nThe preferred one. Write `prefer`, *try to* or _ideally_.\n"), [], "another word, code, and a phrase that is named");
	assert.deepEqual(faults("# A\n\nThe agent *should ideally ask* and **prefer** one.\n"), ["3:12", "3:12"], "emphasis names no phrase");
	assert.deepEqual(faults("# A\n\n- Ask.\n  *Why:* Agents prefer guessing.\n"), [], "a why-line is no requirement");
	assert.deepEqual(faults("# A\n\n## Context\n\n```sh\n# comment\n\n[x](./gone.md)\n```\n\nAgents prefer guessing.\n"), [], "fenced code");
});

plainTest("only fenced code is ignored, and the text after it is read again", () => {
	const clause = "Ideally, ask.";
	for (const [text, line] of [
		[`\`\`\`x\`\`\` is a word.\n\n${clause}`, 5],
		[`\`\`\`md\n\`\`\`sh\n${clause}\n\`\`\`\n\n${clause}`, 8],
		[`\`\`\`\`md\n\`\`\`\n${clause}\n\`\`\`\n${clause}\n\`\`\`\`\n\n${clause}`, 10],
		[`~~~\n\`\`\`\n${clause}\n~~~~\n\n${clause}`, 8],
	] as const) assert.deepEqual(faults(`# A\n\n${text}\n`), [`${line}:12`], text);
});

plainTest("the limit and the phrases are those of the spec", () => {
	const rule = (starts: string) => SPECS.readBlocks("spec.md").find(({ text, kind }) => kind === "bullet" && text.startsWith(starts))!.text;
	assert.equal(rule("A sentence holds"), `A sentence holds at most ${MOST_WORDS} words.`);
	assert.deepEqual([...rule("A rule holds no escape clause").matchAll(/\*([^*]+)\*/g)].map((match) => match[1]), ESCAPE_CLAUSES);
	const numbers = [[1, "Every file of a spec set"], [8, "A sentence holds"], [9, "A requirement file may not link"], [12, "A rule holds no escape clause"]] as const;
	for (const [number, starts] of numbers) {
		const at = SPECS.readBlocks("spec.md").find(({ text }) => text.startsWith(starts))!.line;
		assert.match(SPECS.source("spec.md")[at - 1]!, new RegExp(`^${number}\\. `));
	}
});

plainTest("this spec set is clean", () => {
	assert.deepEqual(checkSpecs(SPECS_DIR), []);
});

plainTest("the command names place, rule and fault, and fails when there is a violation", () => {
	inFolder({ "set/README.md": "# Set\n\n[x](./x.md)\n", "clean/README.md": "# Set\n" }, (folder) => {
		const run = (...args: string[]) => spawnSync(process.execPath, [join(ROOT, "src/check.ts"), ...args], { cwd: folder, encoding: "utf8" });
		const found = run("clean", "set");
		assert.deepEqual([found.status, found.stdout], [1, "set/README.md:3  rule 1  the link leads to no file: ./x.md\n"]);
		const clean = run("clean");
		assert.deepEqual([clean.status, clean.stdout], [0, ""]);
		for (const args of [[], ["nowhere"]]) assert.equal(run(...args).status, 2);
		symlinkSync(join(ROOT, "src"), join(folder, "link"));
		assert.equal(spawnSync(process.execPath, [join(folder, "link/check.ts"), "set"], { cwd: folder }).status, 1, "also through a link");
	});
});
