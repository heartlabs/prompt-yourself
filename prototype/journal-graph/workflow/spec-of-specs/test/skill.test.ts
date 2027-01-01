/** What the agent reads when it loads the skill for a spec review. */

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { normalise, sentencesOf } from "../src/spec-reader.ts";
import { plainTest, specTest } from "../src/spec-test.ts";
import { covers, prompts, ROOT, SPECS } from "./support/specs.ts";

const FOLDER = join(ROOT, "src/spec-review");
const SKILL = readFileSync(join(FOLDER, "SKILL.md"), "utf8");
const [, FRONT = "", BODY = ""] = /^---\n([^]*?)\n---\n([^]*)$/.exec(SKILL) ?? [];

const RULES = SPECS.sectionBlocks("spec-review.md", ["Spec review", "Rules"])
	.filter(({ binding }) => binding)
	.map(({ text }) => text);

specTest("the skill carries every rule of a spec review in the spec's words", [prompts("spec-review.md", ...RULES)], () => {
	assert.ok(RULES.length > 0);
	for (const rule of RULES) assert.ok(normalise(BODY).includes(rule), rule);
});

specTest(
	"there is a skill for a spec review, and its description asks for the mode",
	[covers("spec-review.md", "A skill, which is a file of instructions the agent loads when needed, guides the agent through a spec review.")],
	() => {
		assert.match(FRONT, /^name: spec-review$/m);
		const description = /^description: (.*)$/m.exec(FRONT)?.[1] ?? "";
		assert.match(description, /has to name the mode, `diff` .* or `all`/);
		assert.ok(!/: /.test(description), "no second colon in an unquoted YAML value");
		assert.ok(BODY.indexOf("names no mode") < BODY.indexOf("## Steps"), "the mode comes first");
	},
);

plainTest("the files the skill names exist, counted from its real folder", () => {
	const named = [...BODY.matchAll(/^- `(\.\.[^`]+)`/gm)].map((match) => match[1]!);
	assert.equal(named.length, 3);
	for (const path of named) assert.ok(existsSync(join(FOLDER, path)), path);
});

plainTest("the skill repeats no rule of spec.md", () => {
	const text = normalise(BODY);
	const rules = SPECS.readBlocks("spec.md").filter(({ binding, path, text: rule }) => binding && path[1] === "Rules" && rule.split(" ").length > 4);
	assert.ok(rules.length >= 20);
	for (const rule of rules.flatMap(sentencesOf).filter((sentence) => sentence.split(" ").length > 4)) assert.ok(!text.includes(rule), rule);
});
