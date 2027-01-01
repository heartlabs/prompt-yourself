/** pi-plugin.md, inside the real pi runtime. */

import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { afterEach, beforeEach } from "node:test";
import { foregroundAnsi, parseColor } from "@earendil-works/pi-tui";
import { readStored } from "../../src/artifacts/stored-iteration.ts";
import { ERROR_COLOUR, STATE_COLOURS } from "../../src/harness/badge.ts";
import { STATES, type State } from "../../src/workflow/states.ts";
import { call, PiHost, stopAll } from "../support/pi-host.ts";
import { Project } from "../support/project.ts";
import { covers, plainTest, specTest } from "../support/spec-test.ts";

const CONFIGURED = ["bash", "edit", "read", "write"];

let project: Project;
beforeEach(() => {
	project = new Project();
});
afterEach(async () => {
	await stopAll();
	project.remove();
});

/** Through a quick pass to S7: the shortest way there, without an iteration. */
async function toReflection(pi: PiHost): Promise<void> {
	await pi.type("/proceed q");
	await pi.script([call("workflow_advance", { state: "S6" })], "report").type("/proceed");
	await pi.type("/proceed");
	assert.equal(pi.state, "S7");
}

/** The relative luminance of WCAG 2. */
function luminance(colour: string): number {
	const [r, g, b] = [1, 3, 5].map((at) => {
		const value = Number.parseInt(colour.slice(at, at + 2), 16) / 255;
		return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
	}) as [number, number, number];
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

const userTexts = (pi: PiHost) => pi.session.messages.filter((message) => message.role === "user").map((message) => {
	const { content } = message as { content: string | { text?: string }[] };
	return typeof content === "string" ? content : content.map((part) => part.text ?? "").join("");
});

// ---- Commands -----------------------------------------------------------------------------------

specTest(
	"/workflow alone prints the report of workflow_state and moves nothing",
	[covers("interface.md", "`/workflow` alone fires no event: it prints the report that `workflow_state` reports."), covers("pi-plugin.md", "The pi plugin, called the plugin in this file, implements the harness for pi.")],
	async () => {
		const pi = await PiHost.start(project);
		await pi.type("/workflow");
		assert.equal(pi.ui.notifications.length, 1);
		assert.deepEqual([pi.said, pi.state, pi.requests.length], [[], "S1", 0]);
		await pi.script([call("workflow_state", {})], "ok").type("where are we?");
		assert.equal(pi.results("workflow_state")[0]!.text, pi.ui.notifications[0]!.text);
	},
);

plainTest("a word that is no command is refused, never taken for one that is", async () => {
	const pi = await PiHost.start(project);
	for (const typed of ["/proceed quick", "/proceed Q", "/proceed n now", "/workflow S3", "/workflow off"]) {
		await pi.type(typed);
		assert.match(pi.ui.notifications.at(-1)!.text, /is no workflow command\. There are: /, typed);
		assert.equal(pi.ui.notifications.at(-1)!.tone, "error");
	}
	assert.deepEqual([pi.state, pi.said, pi.requests.length], ["S1", [], 0]);
});

// ---- The S7 selector ----------------------------------------------------------------------------

specTest(
	"the selector opens in S7, offers the way back and the other scope, and owns the input",
	[
		covers("interface.md", "The selector is a dialog that lists choices.", "In `S7` the selector offers the state's only transition, `human: done reflecting`, beside a switch to the other scope."),
		covers("interface.md", "While the selector shows, the selector owns the input, so chat is unavailable rather than discouraged."),
		covers("interface.md", "A dismissed selector reopens on the next typed input, which the selector swallows."),
	],
	async () => {
		const pi = await PiHost.start(project);
		await toReflection(pi);
		assert.deepEqual(pi.ui.selects.map(({ options }) => options), [["back to aligning", "switch to the workflow scope"]]);
		assert.equal(pi.ui.openSelects, 1);

		const requests = pi.requests.length;
		const users = userTexts(pi).length;
		for (const typed of ["hello?", "one more"]) {
			await pi.ui.answer(undefined);
			assert.equal(pi.ui.openSelects, 0, "dismissed");
			await pi.type(typed);
			assert.equal(pi.ui.openSelects, 1, "open again");
		}
		pi.ui.drop();
		await pi.type("anybody there?");
		assert.equal(pi.ui.openSelects, 1, "open again although pi never answered the lost one");
		assert.deepEqual([pi.requests.length, userTexts(pi).length, pi.state], [requests, users, "S7"]);

		await pi.ui.answer("back to aligning");
		assert.equal(pi.state, "S1");
		assert.equal(pi.ui.openSelects, 0);
		await pi.script("hi").type("hello");
		assert.equal(pi.requests.length, requests + 1);
	},
);

specTest(
	"a refused event in S7 opens the selector again",
	[covers("interface.md", "When the harness refuses an event in `S7`, the selector opens again.")],
	async () => {
		const pi = await PiHost.start(project);
		await toReflection(pi);
		for (const typed of ["/proceed", "/proceed q", "/proceed n", "/proceed s", "/workflow project"]) {
			await pi.ui.answer(undefined);
			await pi.type(typed);
			assert.equal(pi.ui.openSelects, 1, typed);
			assert.equal(pi.state, "S7");
		}
		await pi.ui.answer(undefined);
		await pi.press("super+p", "kept");
		assert.deepEqual([pi.ui.openSelects, pi.ui.editorText], [1, "kept"]);
	},
);

plainTest("the selector's switch leaves S7 as it stands, and coming back opens it again", async () => {
	let pi = await PiHost.start(project);
	await toReflection(pi);
	await pi.ui.answer("switch to the workflow scope");
	assert.deepEqual([pi.stored.current, pi.state, pi.stored.places.project.state], ["workflow", "S1", "S7"]);
	assert.equal(pi.ui.openSelects, 0);
	await pi.type("/workflow project");
	assert.equal(pi.ui.openSelects, 1);
	pi = await pi.restart();
	assert.equal(pi.ui.openSelects, 1, "also after a restart");
	assert.equal(pi.ui.selects.length, 1, "once");
});

plainTest("a `!` command in S7 is typed input as well: it does not run", async () => {
	const pi = await PiHost.start(project);
	await toReflection(pi);
	await pi.ui.answer(undefined);
	const result = await pi.inProcess(() => pi.session.extensionRunner.emitUserBash({ type: "user_bash", command: "touch x", excludeFromContext: false, cwd: project.dir }));
	assert.equal(result?.result?.exitCode, 1);
	assert.equal(pi.ui.openSelects, 1);
});

// ---- The key ------------------------------------------------------------------------------------

specTest(
	"the key fires proceed, then sends the text as the human's message, word for word",
	[
		covers("pi-plugin.md", "The key for `/proceed` is `⌘P` (`super+p`), with `⌃⌥P` (`ctrl+alt+p`) registered beside it as the fallback."),
		covers("pi-plugin.md", "The user message the key sends has pi's message type for text the human typed."),
		covers("interface.md", "`/proceed` has a key.", "Immediately after the state change, the harness sends the text in the input as a user message."),
		covers("interface.md", "A user message is only ever text the human typed and submitted, exactly as written, with nothing added."),
		covers("interface.md", "The input text the key sends is the only user message the harness sends."),
	],
	async () => {
		for (const [key, text] of [["super+p", "  yes, both\n\nand /proceed is text  "], ["ctrl+alt+p", "/proceed q"]] as const) {
			project.remove();
			project = new Project();
			const pi = await PiHost.start(project);
			await pi.script("on it").press(key, text);
			assert.equal(pi.state, "S2");
			assert.equal(pi.ui.editorText, "");
			assert.deepEqual(userTexts(pi), [text]);
			assert.equal(pi.requests.length, 1, "one turn, not two");
			assert.deepEqual(pi.lastRequest.messages.map((message) => message.text).filter((said) => !said.startsWith("<workflow>")), [pi.said[0], text], "after the state change");
			assert.match(pi.lastRequest.sections[0]!, /S2 \(SPEC\)/);
			await pi.stop();
		}
	},
);

specTest(
	"without text the key does what /proceed does",
	[covers("interface.md", "When the harness does not ignore the key, the key has the same effect as typing `/proceed` without arguments."), covers("interface.md", "An empty or whitespace-only input sends no user message.")],
	async () => {
		const seen = [];
		for (const act of [(pi: PiHost) => pi.type("/proceed"), (pi: PiHost) => pi.press("super+p", ""), (pi: PiHost) => pi.press("super+p", " \n ")]) {
			project.remove();
			project = new Project();
			const pi = await PiHost.start(project);
			await act(pi.script("spec"));
			await act(pi.script("plan"));
			seen.push([pi.state, pi.said, userTexts(pi), pi.requests.length, pi.stored.places]);
			await pi.stop();
		}
		assert.deepEqual(seen[1], seen[0]);
		assert.deepEqual(seen[2], seen[0]);
		assert.deepEqual(seen[0]![2], []);
	},
);

specTest(
	"the text stays in the input when the state does not move or the destination has no chat",
	[covers("interface.md", "When the state does not move, the text stays in the input untouched.", "When the destination has chat disabled, the text also stays.")],
	async () => {
		const pi = await PiHost.start(project);
		await pi.type("/proceed q");
		await pi.script([call("workflow_advance", { state: "S6" })], "report").type("/proceed");
		const requests = pi.requests.length;
		await pi.press("super+p", " good work ");
		assert.deepEqual([pi.state, pi.ui.editorText, pi.requests.length, userTexts(pi)], ["S7", " good work ", requests, []]);

		const owner = await PiHost.start(project);
		await owner.script("x").type("/proceed");
		await pi.ui.answer("back to aligning");
		await pi.press("super+p", " my answer ");
		assert.deepEqual([pi.state, pi.ui.editorText, pi.requests.length, userTexts(pi)], ["S1", " my answer ", requests, []]);

		await pi.type("/workflow repair");
		await pi.press("super+p", "in repair");
		assert.deepEqual([pi.ui.editorText, pi.requests.length], ["in repair", requests]);
	},
);

// ---- Off and on ---------------------------------------------------------------------------------

specTest(
	"turned off, pi behaves as without the plugin, and the agent has the configured tools",
	[
		covers("interface.md", "`/workflow disable` turns every feature of the harness off, so that the host behaves exactly as without the harness."),
		covers("interface.md", "The harness answers every other workflow command with an error."),
		covers("interface.md", "While the workflow is off, `/workflow enable` is the only workflow command that acts."),
	],
	async () => {
		const pi = await PiHost.start(project);
		await pi.script("spec").type("/proceed");
		const places = pi.stored.places;
		const disk = project.snapshot();
		await pi.type("/workflow disable");
		assert.deepEqual(pi.tools, CONFIGURED);
		assert.match(pi.ui.border().line, /^─+$/);
		await pi.script([call("write", { path: "src/free.ts", content: "x" }), call("bash", { command: "echo free" })], "done").type("work");
		assert.deepEqual(pi.lastRequest.sections, []);
		assert.deepEqual([...pi.lastRequest.tools].sort(), CONFIGURED);
		assert.ok(project.has("src/free.ts"));
		assert.match(pi.results("bash")[0]!.text, /free/);

		for (const typed of ["/proceed", "/proceed q", "/proceed n", "/proceed s", "/workflow", "/workflow improve", "/workflow project", "/workflow repair", "/workflow disable", "/workflow what"]) {
			const before = pi.ui.notifications.length;
			await pi.type(typed);
			assert.equal(pi.ui.notifications.length, before + 1, typed);
			assert.equal(pi.ui.notifications.at(-1)!.tone, "error", typed);
			assert.match(pi.ui.notifications.at(-1)!.text, /is off/, typed);
		}
		await pi.press("super+p", "stay");
		assert.equal(pi.ui.editorText, "stay");

		await pi.type("/workflow enable");
		assert.match(pi.ui.border().line, /S2 \(SPEC\)$/);
		assert.ok(pi.tools.includes("bash_approved"));
		assert.deepEqual(pi.stored.places, places);
		const after = project.snapshot();
		delete after["project/src/free.ts"];
		assert.deepEqual(after, disk);
		await pi.script("back").type("hello");
		assert.equal(pi.lastRequest.sections.length, 1);
	},
);

plainTest("in S7 turned off, chat is back; turned on, the selector is", async () => {
	const pi = await PiHost.start(project);
	await toReflection(pi);
	await pi.ui.answer(undefined);
	await pi.type("/workflow disable");
	await pi.script("free chat").type("hello");
	assert.equal(pi.lastRequest.messages.at(-1)!.text, "hello");
	assert.equal(pi.ui.openSelects, 0);
	await pi.type("/workflow enable");
	assert.equal(pi.ui.openSelects, 1);
});

specTest(
	"off and on belong to the running pi instance and are not stored",
	[covers("interface.md", "Both commands affect only the host process where the human uses them, and the harness persists nothing about them."), covers("pi-plugin.md", "pi's `/reload` ends the effect of `/workflow disable`.")],
	async () => {
		let pi = await PiHost.start(project);
		const other = await PiHost.start(project);
		await pi.script("hi").type("hello");
		const state = pi.session.sessionManager.getEntries().filter((entry) => entry.type === "custom").length;
		await pi.type("/workflow disable");
		assert.equal(pi.session.sessionManager.getEntries().filter((entry) => entry.type === "custom").length, state);
		assert.ok(other.tools.includes("bash_approved"));
		await other.type("/proceed q");
		assert.equal(other.state, "S5");

		await pi.newSession();
		assert.deepEqual(pi.tools, CONFIGURED, "the instance is off, not the session");
		await pi.reload();
		assert.ok(pi.tools.includes("bash_approved"));

		await pi.script("hi").type("hello");
		await pi.type("/workflow disable");
		pi = await pi.restart();
		assert.ok(pi.tools.includes("bash_approved"));
		assert.match(pi.ui.border().line, /S1 \(ALIGN\)$/);
	},
);

specTest(
	"stored data the harness cannot read does not turn the workflow off, and the command still does",
	[covers("interface.md", "When the human turns the workflow off or on, the harness tells the human and the agent in one line.", "That line enters the transcript and the model context."), covers("interface.md", "`/workflow disable` and `/workflow enable` work in every state and in repair mode."), covers("interface.md", "The harness never turns the workflow off on its own, except in the kinds of session that the file of the harness implementation names.")],
	async () => {
		mkdirSync(dirname(project.paths().stored), { recursive: true });
		writeFileSync(project.paths().stored, "{ broken");
		const pi = await PiHost.start(project);
		await pi.script("hm").type("hello");
		assert.match(pi.lastRequest.sections[0]!, /REPAIR mode/);

		await pi.type("/workflow disable");
		assert.match(pi.said.at(-1)!, /now off/);
		assert.deepEqual(pi.tools, CONFIGURED);
		assert.match(pi.ui.border().line, /^─+$/);
		await pi.script("free").type("hello");
		assert.deepEqual(pi.lastRequest.sections, []);
		assert.ok(pi.lastRequest.messages.some(({ text }) => /now off/.test(text)), "the agent reads it too");

		await pi.type("/workflow enable");
		assert.match(pi.said.at(-1)!, /on again, in REPAIR mode/);
		assert.match(pi.ui.border().line, / REPAIR$/);
		await pi.script("ok").type("hello");
		assert.ok(pi.lastRequest.messages.some(({ text }) => /on again/.test(text)));
	},
);

plainTest("the human's own choice of tools survives the workflow, a restart and turning it off", async () => {
	let pi = await PiHost.start(project, { tools: ["read", "grep", "edit", "workflow_advance", "workflow_state", "bash_approved"] });
	await pi.script("hi").type("hello");
	assert.ok(pi.tools.includes("grep") && pi.tools.includes("edit") && !pi.tools.includes("write"));
	await pi.type("/workflow disable");
	assert.deepEqual(pi.tools, ["edit", "grep", "read"]);
	pi = await pi.restart();
	await pi.type("/workflow disable");
	assert.deepEqual(pi.tools, ["edit", "grep", "read"]);
});

// ---- Storage ------------------------------------------------------------------------------------

specTest(
	"the session's state stands in pi's session file, and the newest entry counts",
	[covers("pi-plugin.md", "The plugin stores what `harness.md` keeps across a restart for each session in pi's session file, one entry per session.")],
	async () => {
		const pi = await PiHost.start(project);
		await pi.script("spec").type("/proceed");
		await pi.type("/workflow improve");
		const entries = pi.entriesOnDisk().map((line) => JSON.parse(line)).filter((entry) => entry.customType === "workflow-session");
		const { sessionId } = pi.session;
		assert.deepEqual(entries.at(-1).data, {
			sessionId,
			current: "workflow",
			places: { project: { state: "S2", iteration: 1 }, workflow: { state: "S1", iteration: null } },
			tools: ["read", "bash", "edit", "write"],
		});
		assert.ok(entries.every((entry) => entry.data.sessionId === sessionId), "one kind of entry, for this session");
	},
);

plainTest("going back in the conversation does not move the workflow", async () => {
	const pi = await PiHost.start(project);
	await pi.script("hi").type("hello");
	const early = pi.session.sessionManager.getLeafId()!;
	await pi.script("spec").type("/proceed");
	await pi.inProcess(() => pi.session.navigateTree(early, { summarize: false }));
	const again = await pi.restart();
	assert.equal(again.state, "S2");
	assert.equal(again.repair, null);
	assert.match(again.ui.border().line, /S2 \(SPEC\)$/);
	await again.script("x").type("go on");
	assert.match(again.lastRequest.sections[0]!, /S2 \(SPEC\)/);
});

// ---- The badge ----------------------------------------------------------------------------------

specTest(
	"the badge stands flush right on the editor's bottom border and names state and scope",
	[
		covers("pi-plugin.md", "The plugin shows the badge on the editor's bottom border: right-aligned, flush with the terminal edge, just below the input."),
		covers("interface.md", "The harness shows the state as a badge."),
		covers("interface.md", "The badge shows the state's name, which `workflow.md` states, in parentheses after the number: `S1 (ALIGN)`."),
		covers("interface.md", "The badge costs no extra line.", "The badge shows the current scope's state.", "The badge marks the workflow scope in words: `S3 (PLAN · WORKFLOW)`.", "The project scope stays unmarked."),
		covers("interface.md", "In repair mode, the badge shows `REPAIR` instead of the state, with no scope marker."),
	],
	async () => {
		const pi = await PiHost.start(project);
		const badge = () => /^─+ (.*)$/.exec(pi.ui.border(60).line)?.[1];
		assert.equal(badge(), "S1 (ALIGN)");
		for (const width of [30, 60, 200]) assert.equal(pi.ui.border(width).line.length, width);
		assert.ok(!pi.ui.border(5).line.includes("S1"), "too narrow: the border stays whole");
		assert.equal(pi.ui.border(5).line.length, 5);
		await pi.type("/workflow improve");
		assert.equal(badge(), "S1 (ALIGN · WORKFLOW)");
		await pi.script("spec").type("/proceed");
		await pi.script("plan").type("/proceed");
		assert.equal(badge(), "S3 (PLAN · WORKFLOW)");
		await pi.type("/workflow project");
		assert.equal(badge(), "S1 (ALIGN)");
		await pi.type("/workflow improve");
		await pi.type("/workflow repair");
		assert.equal(badge(), "REPAIR");
	},
);

specTest(
	"every state has a bold colour of its own, and errors have another",
	[
		covers("interface.md", "The name is bold and colour-coded, and the colours differ between the states so that the current state pops out."),
		covers("interface.md", "Repair mode and a blocked session are errors and take their own colour.", "A blocked session is colour only, with no marker character."),
	],
	async () => {
		const colours = [...STATES.map((state) => STATE_COLOURS[state]), ERROR_COLOUR];
		for (const depth of ["truecolor", "256color"] as const) {
			const shown = colours.map((colour) => foregroundAnsi(parseColor(colour), depth));
			assert.equal(new Set(shown).size, colours.length, `${depth}: ${shown.map((code) => JSON.stringify(code)).join()}`);
		}
		for (const colour of colours) {
			for (const background of ["#1e1e1e", "#ffffff"]) {
				const [light, dark] = [luminance(colour), luminance(background)].sort((one, other) => other - one) as [number, number];
				assert.ok((light + 0.05) / (dark + 0.05) >= 3, `${colour} on ${background}: ${((light + 0.05) / (dark + 0.05)).toFixed(2)}`);
			}
		}

		const owner = await PiHost.start(project);
		assert.deepEqual(owner.ui.border().styles, [{ text: "S1 (ALIGN)", style: { fg: parseColor(STATE_COLOURS.S1), bold: true } }]);
		const blocked = await PiHost.start(project);
		await owner.script("x").type("/proceed");
		assert.deepEqual(owner.ui.border().styles, [{ text: "S2 (SPEC)", style: { fg: parseColor(STATE_COLOURS.S2), bold: true } }]);
		assert.deepEqual(blocked.ui.border().styles, [{ text: "S1 (ALIGN)", style: { fg: parseColor(ERROR_COLOUR), bold: true } }]);
		await blocked.type("/workflow repair");
		assert.deepEqual(blocked.ui.border().styles, [{ text: "REPAIR", style: { fg: parseColor(ERROR_COLOUR), bold: true } }]);
	},
);

plainTest("an idle session notices trouble by itself within the watch interval", async () => {
	const pi = await PiHost.start(project);
	pi.ui.border();
	const wait = () => pi.inProcess(() => new Promise((resolve) => setTimeout(resolve, 2300)));
	await wait();
	assert.ok(pi.ui.redraws > 0, "the badge is drawn again without a key press");
	assert.deepEqual(pi.said, []);
	mkdirSync(dirname(project.paths().stored), { recursive: true });
	writeFileSync(project.paths().stored, "{ broken");
	await wait();
	assert.match(pi.said[0] ?? "", /REPAIR mode/);
	assert.equal(pi.said.length, 1);
});

// ---- Headless modes -----------------------------------------------------------------------------

specTest(
	"print and json run without the workflow, and say so once on stderr",
	[
		covers("pi-plugin.md", "`print` (`-p`) and `json` cannot show a dialog, so the workflow stays off there."),
		covers("pi-plugin.md", "When headless mode keeps the workflow off, the plugin adds one line on stderr to indicate that."),
		covers("pi-plugin.md", "Headless mode keeps the workflow off for the whole session, not per scope."),
	],
	async () => {
		for (const mode of ["print", "json"] as const) {
			const pi = await PiHost.start(project, { mode });
			assert.equal(pi.stderr.length, 1);
			assert.ok(!pi.stderr[0]!.includes("\n") && pi.stderr[0]!.includes("PI_WORKFLOW=1"));
			await pi.script([call("write", { path: `src/${mode}.ts`, content: "x" })], "ok").type("write");
			assert.ok(project.has(`src/${mode}.ts`));
			assert.deepEqual(pi.lastRequest.sections, []);
			assert.deepEqual([...pi.lastRequest.tools].sort(), CONFIGURED);
			for (const typed of ["/proceed", "/workflow improve", "/workflow enable", "/workflow"]) await pi.type(typed);
			assert.equal(pi.requests.length, 2);
			assert.deepEqual([pi.said, readStored(project.paths().stored).open], [[], null]);
			assert.deepEqual(pi.tools, CONFIGURED);
			assert.deepEqual(pi.errors, []);
			await pi.stop();
		}
	},
);

plainTest("a governed session resumed in print mode is free, and governed again in the terminal", async () => {
	let pi = await PiHost.start(project);
	await pi.script("spec").type("/proceed");
	pi = await pi.restart({ mode: "print" });
	assert.deepEqual(pi.tools, CONFIGURED);
	await pi.script("ok").type("hello");
	assert.deepEqual(pi.lastRequest.sections, [], "the section of the earlier run is gone");
	pi = await pi.restart({ mode: "tui" });
	assert.equal(pi.state, "S2");
	assert.ok(pi.tools.includes("bash_approved"), "governed");
});

specTest(
	"PI_WORKFLOW=1 turns the workflow on in print mode, without the events that need a key",
	[covers("pi-plugin.md", "`PI_WORKFLOW=1` turns the workflow on for that invocation, and the human still cannot fire the events that need a key.")],
	async () => {
		let pi = await PiHost.start(project, { mode: "print", env: "1" });
		assert.deepEqual(pi.stderr, []);
		await pi.script([call("write", { path: "src/no.ts", content: "x" }), call("bash_approved", { command: "touch no", purpose: "p", why_safe: "w" })], "ok").type("write");
		assert.ok(!project.has("src/no.ts") && !project.has("no"));
		assert.ok(pi.results("write")[0]!.isError && /dialog/.test(pi.results("bash_approved")[0]!.text));
		assert.match(pi.lastRequest.sections[0]!, /S1 \(ALIGN\)/);
		await toReflection(pi);
		await pi.type("hello?");
		assert.match(pi.stderr.at(-1)!, /selector needs a dialog/);
		assert.equal(pi.state, "S7");
		assert.equal(pi.ui.selects.length, 0);
		await pi.stop();

		pi = await PiHost.start(project, { mode: "print", env: "0" });
		assert.equal(pi.stderr.length, 1, "only 1 turns it on");
	},
);

specTest(
	"rpc is governed like the terminal, dialogs included",
	[covers("pi-plugin.md", "`rpc` has dialogs, so the workflow governs there as usual.")],
	async () => {
		const pi = await PiHost.start(project, { mode: "rpc" });
		assert.deepEqual(pi.stderr, []);
		assert.ok(pi.tools.includes("bash_approved"), "governed");
		pi.ui.confirmAnswer = true;
		await pi.script([call("bash_approved", { command: "echo yes", purpose: "says yes", why_safe: "only prints" })], "ok").type("go");
		assert.match(pi.ui.confirms[0]!.message, /echo yes[\s\S]*says yes[\s\S]*only prints/);
		assert.match(pi.results("bash_approved")[0]!.text, /yes/);
		pi.ui.confirmAnswer = false;
		await pi.script([call("bash_approved", { command: "touch no", purpose: "p", why_safe: "w" })], "ok").type("go");
		assert.ok(!project.has("no"));
		await toReflection(pi);
		await pi.ui.answer("back to aligning");
		assert.equal(pi.state, "S1");
	},
);

// ---- Data of the version before December 2026 ---------------------------------------------------

/** A session file and a stored iteration as the old plugin left them. */
async function oldSession(entries: object[], state: string | null, id = 16): Promise<PiHost> {
	const pi = await PiHost.start(project, { mode: "print" });
	await pi.script("hi").type("hello");
	for (const data of entries) pi.session.sessionManager.appendCustomEntry("workflow-state", data);
	pi.session.sessionManager.appendCustomEntry("workflow-tools", { tools: ["read", "bash", "edit", "write"] });
	const { sessionId, sessionFile } = pi.session;
	const iteration = state && { sessionId, sessionPath: sessionFile, state, iterationId: id, startedAt: "2026-12-01T10:00:00.000Z", updatedAt: "2026-12-02T10:00:00.000Z" };
	mkdirSync(dirname(project.paths().stored), { recursive: true });
	writeFileSync(project.paths().stored, JSON.stringify({ version: 3, iteration, lastIterationId: id, closed: {}, focus: {} }));
	if (iteration) project.write("PLAN.md", `# Plan — iteration ${id}\n\nOld work.\n`);
	return pi.restart({ mode: "tui" });
}

plainTest("an iteration that the old version left open goes on, in every state, and ends as it should", async () => {
	const moved: Record<string, State> = { S1: "S2", S2: "S2", S3: "S3", S4: "S4", S5: "S5", S6: "S6", S7: "S6", S8: "S2", IDLE: "S2" };
	for (const [old, state] of Object.entries(moved)) {
		project.remove();
		project = new Project();
		const pi = await oldSession([{ scope: "project", state: "S2", current: "project" }, { scope: "project", state: old, current: "project" }], old);
		assert.equal(pi.state, state, old);
		assert.equal(pi.repair, null, old);
		assert.deepEqual(pi.stored.places.project, { state, iteration: 16 });
		assert.deepEqual(pi.stored.tools, ["read", "bash", "edit", "write"]);
		await pi.type("/proceed n");
		assert.match(project.read("archive/PLAN-16.md"), /> abandoned [\s\S]*Old work/);
		await pi.script("new").type("/proceed");
		assert.equal(readStored(project.paths().stored).open?.id, 17);
		await pi.stop();
	}
});

plainTest("an old session without an iteration starts where that makes sense", async () => {
	const moved: Record<string, State> = { IDLE: "S1", S1: "S1", S2: "S1", S4: "S4Q", S5: "S5", S6: "S6", S7: "S7", S8: "S1" };
	for (const [old, state] of Object.entries(moved)) {
		project.remove();
		project = new Project();
		const pi = await oldSession([{ scope: "workflow", state: "IDLE", current: "workflow" }, { scope: "project", state: old, current: "project" }], null);
		assert.deepEqual([pi.state, pi.repair, pi.stored.current], [state, null, "project"], old);
		await pi.stop();
	}
});

plainTest("a fork of an old session is a new session, before and after its parent moved on", async () => {
	const old = { scope: "project", state: "S4", current: "project" };
	const pi = await oldSession([old], null);
	assert.equal(pi.state, "S4Q");
	const file = pi.sessionFile;
	await pi.fork(pi.session.sessionManager.getLeafId()!);
	assert.deepEqual([pi.state, pi.repair, pi.tools.includes("bash_approved")], ["S1", null, true]);
	await pi.switchTo(file);
	await pi.type("/proceed n");
	await pi.fork(pi.session.sessionManager.getLeafId()!);
	assert.deepEqual([pi.state, pi.repair, pi.tools.includes("bash_approved")], ["S1", null, true]);
});
