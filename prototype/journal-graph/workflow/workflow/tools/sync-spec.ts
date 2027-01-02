/**
 * Copies the rules the agent has to read from the specs into `src/harness/spec-text.generated.ts`,
 * word for word. Run `npm run sync-spec` after a spec change; `npm test` fails while it is stale.
 *
 * The copy is checked in, not read at run time: while the workflow's own specs are being edited, the
 * running agent keeps the rules the running code implements.
 */

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Block, SpecSet } from "../../spec-of-specs/src/spec-reader.ts";
import { SPEC_OF_SPECS, WORKFLOW_SPECS } from "./spec-reader.ts";

const { sectionBlocks, subheadings } = WORKFLOW_SPECS;

const TARGET = join(dirname(fileURLToPath(import.meta.url)), "..", "src", "harness", "spec-text.generated.ts");

function bullets(file: string, section: readonly string[], keep: (block: Block) => boolean = () => true, specs: SpecSet = WORKFLOW_SPECS): string[] {
	return specs
		.sectionBlocks(file, section)
		.filter((block) => block.binding && block.kind === "bullet" && keep(block))
		.map((block) => block.text);
}

/** Bullets, each followed by its example. */
function withExamples(file: string, section: readonly string[], keep: (block: Block) => boolean = () => true): string[] {
	const texts: string[] = [];
	let kept = false;
	for (const block of sectionBlocks(file, section)) {
		if (block.kind === "bullet") kept = block.binding && keep(block);
		if (kept && block.kind === "bullet") texts.push(block.text);
		if (kept && block.kind === "example") texts[texts.length - 1] += ` ${block.text}`;
	}
	return texts;
}

function keywordTexts(): string[] {
	const permission = SPEC_OF_SPECS.sectionBlocks("spec.md", ["Keywords"])
		.flatMap((block) => block.text.split(/(?<=\.) /))
		.filter((sentence) => sentence.startsWith("Without the human's permission"));
	return [...bullets("spec.md", ["Keywords"], undefined, SPEC_OF_SPECS), ...permission];
}

const aboutAgent = (block: Block) => /\bthe agent\b/i.test(block.text);

function stateTexts(): Record<string, { purpose: string; rules: string[] }> {
	const texts: Record<string, { purpose: string; rules: string[] }> = {};
	for (const heading of subheadings("workflow.md", "States").filter((name) => /^S\d/.test(name))) {
		const id = heading.split(" ")[0]!;
		const purpose = sectionBlocks("workflow.md", [heading, "Context"]).find((block) =>
			block.text.startsWith("**Purpose** — "),
		);
		if (!purpose) throw new Error(`workflow.md: ${heading} states no purpose`);
		texts[id] = {
			purpose: purpose.text.replace("**Purpose** — ", ""),
			rules: withExamples("workflow.md", [heading, "Rules"]),
		};
	}
	return texts;
}

function gateTexts(): Record<string, string[]> {
	const names = subheadings("workflow.md", "Gates").filter((name) => name !== "Context" && name !== "Rules");
	return Object.fromEntries(names.map((name) => [name.toLowerCase(), bullets("workflow.md", ["Gates", name])]));
}

export function generate(): string {
	const empty = (value: unknown) => JSON.stringify(value).includes("[]");
	const parts: [string, string, unknown][] = [
		["KEYWORD_TEXT", "spec.md of the spec of specs, Keywords: what the capital words in the rules mean.", keywordTexts()],
		[
			"SCOPE_TEXT",
			"workflow.md, The two scopes: which file belongs to which scope.",
			withExamples("workflow.md", ["The two scopes"], (block) => /\bholds (the|a) file\b/.test(block.text)),
		],
		["STATE_TEXT", "workflow.md, States: purpose and rules per state.", stateTexts()],
		["GATE_TEXT", "workflow.md, Gates: the criteria per gate.", gateTexts()],
		[
			"FIRING_TEXT",
			"workflow.md, Gates: what the agent does before it fires an event.",
			bullets("workflow.md", ["Gates", "Rules"], (block) => block.text.startsWith("Before the agent fires")),
		],
		[
			"SHELL_TEXT",
			"harness.md, Shell approval: the rules on the agent.",
			withExamples("harness.md", ["Shell approval", "Rules"], (block) => aboutAgent(block) && !block.text.startsWith("The harness's")),
		],
		[
			"REPAIR_TEXT",
			"harness.md, Repair mode: the rules on the agent.",
			bullets("harness.md", ["Repair mode", "Rules"], (block) => aboutAgent(block) || block.text.includes("private detail")),
		],
		[
			"SPIKE_TEXT",
			"spike-iterations.md: the rules on the agent's work, per section.",
			{
				pattern: bullets("spike-iterations.md", ["The pattern"]),
				brief: [
					...bullets("artifacts.md", ["The scope's artifacts"], (block) => block.text.includes("is not part of that spec set")),
					...bullets("spike-iterations.md", ["The spike brief"]),
				],
				banner: sectionBlocks("spike-iterations.md", ["The spike brief"])
					.filter((block) => block.kind === "quote")
					.map((block) => block.text),
				plan: bullets("spike-iterations.md", ["The plan"]),
				scratch: bullets("spike-iterations.md", ["The scratch folder"]),
			},
		],
		[
			"CLAUDE_TEXT",
			"claude-plugin.md, Tools: the rules that only an agent in Claude Code reads.",
			{ questions: bullets("claude-plugin.md", ["Tools"], (block) => block.text.includes("`AskUserQuestion`")) },
		],
	];
	for (const [name, , value] of parts) if (empty(value)) throw new Error(`${name}: the specs hold no text for a part of it`);
	const body = parts
		.map(([name, comment, value]) => `/** ${comment} */\nexport const ${name} = ${JSON.stringify(value, null, "\t")} as const;\n`)
		.join("\n");
	return `// Generated by tools/sync-spec.ts from the specs. Do not edit: run \`npm run sync-spec\`.\n\n${body}`;
}

export function isCurrent(): boolean {
	return readFileSync(TARGET, "utf8") === generate();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	writeFileSync(TARGET, generate());
	console.log(`written: ${TARGET}`);
}
