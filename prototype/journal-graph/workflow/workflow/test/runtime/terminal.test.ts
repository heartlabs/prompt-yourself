/** What only a screen can show: pi's real interactive mode on a simulated terminal. */

import assert from "node:assert/strict";
import { join } from "node:path";
import { after, afterEach, beforeEach } from "node:test";
import { CustomEditor } from "@earendil-works/pi-coding-agent";
import { call } from "../support/pi-host.ts";
import { Project } from "../support/project.ts";
import { covers, plainTest, specTest } from "../support/spec-test.ts";
import { KEY, plain, Terminal, type TerminalOptions } from "../support/terminal.ts";

let project: Project;
let open: Terminal[] = [];
const start = async (options: TerminalOptions = {}) => {
	const pi = await Terminal.start(project, options);
	open.push(pi);
	return pi;
};
beforeEach(() => {
	project = new Project();
	for (const name of ["memory", "badge"]) delete (globalThis as Record<symbol, unknown>)[Symbol.for(`pi-workflow.${name}`)];
});
afterEach(async () => {
	for (const pi of open) await pi.stop();
	open = [];
	project.remove();
});
// pi's interactive mode leaves timers and signal handlers behind.
after(() => setTimeout(() => process.exit(process.exitCode ?? 0), 100).unref());

const advance = (state: string) => [call("workflow_advance", { state })];
const SELECTOR = "reflect on the iteration";

async function toReflection(pi: Terminal): Promise<void> {
	await pi.type("/proceed q");
	await pi.script(advance("S6"), "report").type("/proceed");
	await pi.type("/proceed");
	assert.equal(pi.state, "S7");
}

specTest(
	"the badge is part of the border: no extra line, flush right, at every width",
	[covers("interface.md", "The badge costs no extra line."), covers("pi-plugin.md", "right-aligned, flush with the terminal edge, just below the input")],
	async () => {
		const pi = await start();
		assert.equal(pi.editor.constructor, CustomEditor, "pi's own editor");
		const long = Array.from({ length: 60 }, (_, line) => `line ${line}`).join("\n");
		const drawn = new Map<string, string[]>();
		const texts = ["", "one line", long];
		const widths = [1, 5, 12, 13, 14, 30, 80, 200];
		const each = (visit: (key: string, lines: string[], width: number) => void) => {
			for (const text of texts) {
				pi.editor.setText(text);
				if (text === long) for (let row = 0; row < 30; row += 1) pi.editor.handleInput(KEY.up);
				for (const width of widths) visit(`${texts.indexOf(text)}/${width}`, pi.editor.render(width).map(plain), width);
			}
			pi.editor.setText("");
		};
		each((key, lines) => drawn.set(key, lines));
		await pi.type("/workflow disable");
		each((key, lines, width) => {
			const withBadge = drawn.get(key)!;
			assert.equal(withBadge.length, lines.length, key);
			assert.deepEqual(withBadge.slice(0, -1), lines.slice(0, -1), key);
			assert.equal(withBadge.at(-1)!.length, width, key);
			assert.ok(!lines.at(-1)!.includes("S1"), "gone while off");
			if (width >= 14) assert.ok(withBadge.at(-1)!.endsWith("─ S1 (ALIGN)") || withBadge.at(-1)!.endsWith(" S1 (ALIGN)"), key);
		});
	},
);

specTest(
	"the plugin leaves another extension's editor alone",
	[covers("interface.md", "so that the host behaves exactly as without the harness")],
	async () => {
		project.write("../editor.ts", `import { CustomEditor } from "@earendil-works/pi-coding-agent";
			class OtherEditor extends CustomEditor {}
			export default (pi) => pi.on("session_start", (_event, ctx) => ctx.ui.setEditorComponent((tui, theme, keys) => new OtherEditor(tui, theme, keys, { embedWorkingStatus: true })));`);
		const pi = await start({ before: [join(project.base, "editor.ts")] });
		assert.equal(pi.editor.constructor.name, "OtherEditor");
		assert.match(pi.slot().at(-1)!, / S1 \(ALIGN\)$/);
		await pi.type("/workflow disable");
		assert.equal(pi.editor.constructor.name, "OtherEditor");
	},
);

plainTest("text sent with the key is in the input history, and /reload and disable keep the history", async () => {
	const pi = await start();
	await pi.script("hi").type("first message");
	await pi.press(..."sent with the key");
	await pi.script("spec").press(KEY.superP);
	await pi.settle();
	assert.deepEqual(pi.userTexts, ["first message", "sent with the key"]);
	for (const command of ["/reload", "/workflow disable"]) {
		await pi.type(command);
		const back: string[] = [];
		for (let presses = 0; presses < 6; presses += 1) {
			await pi.press(KEY.up);
			back.push(pi.editor.getText());
		}
		assert.ok(back.includes("sent with the key") && back.includes("first message"), `${command}: ${back.join(" | ")}`);
		pi.editor.setText("");
	}
});

specTest(
	"both keys reach the plugin, also over an open completion list",
	[covers("interface.md", "When the harness does not ignore the key, the key has the same effect as typing `/proceed` without arguments.")],
	async () => {
		const pi = await start();
		await pi.script("spec").press(..."/pro", KEY.superP);
		await pi.settle();
		assert.deepEqual([pi.state, pi.userTexts], ["S2", ["/pro"]]);
		await pi.script("plan").press(KEY.ctrlAltP);
		await pi.settle();
		assert.equal(pi.state, "S3");
	},
);

specTest(
	"the key pressed twice at once moves one state and loses no text",
	[covers("interface.md", "While a message the key sent waits for its turn, the harness treats the turn as running.")],
	async () => {
		const pi = await start();
		await pi.press(..."my answer");
		await pi.script("spec").press(KEY.superP, KEY.superP);
		await pi.settle();
		assert.deepEqual([pi.state, pi.userTexts], ["S2", ["my answer"]]);
	},
);

specTest(
	"the selector takes the place of the input, can be dismissed, and comes back with the next input",
	[
		covers("interface.md", "While the selector shows, the selector owns the input, so chat is unavailable rather than discouraged."),
		covers("interface.md", "A dismissed selector reopens on the next typed input, which the selector swallows."),
	],
	async () => {
		const pi = await start();
		await toReflection(pi);
		await pi.until(SELECTOR);
		await pi.press(..."hello");
		assert.equal(pi.editor.getText(), "", "typing does not reach the input");
		for (const typed of ["hello?", "/workflow", "/workflow nonsense", "/proceed", "!touch marker", "/session", "/sess", "/new"]) {
			await pi.press(KEY.escape);
			assert.ok(!pi.dialogOpen, `dismissed before ${typed}`);
			await pi.type(typed);
			await pi.until(SELECTOR);
			assert.ok(pi.dialogOpen, typed);
			assert.equal(pi.editor.getText(), "", typed);
		}
		assert.ok(!project.has("marker"));
		assert.ok(!pi.transcript.includes("Session Info"), "pi's own commands do not run either");
		await pi.press(KEY.enter);
		await pi.settle();
		assert.deepEqual([pi.state, pi.dialogOpen, pi.userTexts], ["S1", false, []]);
	},
);

specTest(
	"an open dialog shows the badge too, and costs no extra line for it",
	[covers("interface.md", "The harness shows the state as a badge.", "The badge costs no extra line.")],
	async () => {
		const pi = await start();
		pi.script([call("bash_approved", { command: "echo a", purpose: "p", why_safe: "w" })], "ok");
		void pi.type("go");
		await pi.until("y approve · n deny");
		assert.match(pi.slot().find((line) => line.includes("y approve"))!, / S1 \(ALIGN\)$/);
		assert.equal(pi.slot().find((line) => line.includes("y approve"))!.length, 100);
		for (const width of [12, 20, 30, 40]) {
			const lines = pi.slot(width).filter((line) => line.includes("S1 (ALIGN)"));
			assert.equal(lines.length, 1, `${width} columns`);
			assert.equal(lines[0]!.length, width);
		}
		await pi.press(KEY.escape);
		await pi.settle();

		await toReflection(pi);
		await pi.until(SELECTOR);
		const drawn = pi.slot();
		assert.match(drawn.at(-1)!, /^─+ S7 \(NOTES\)$/);
		assert.equal(drawn.at(-1)!.length, 100);
		assert.match(drawn[0]!, /^─+$/);
	},
);

specTest(
	"in S7 the workflow's own commands work, and outside of it pi's do",
	[covers("interface.md", "`/workflow disable` and `/workflow enable` work in every state and in repair mode.")],
	async () => {
		const pi = await start();
		await pi.type("/session");
		assert.ok(pi.transcript.includes("Session Info"));
		await toReflection(pi);
		await pi.press(KEY.escape);
		// Enter completes a command first when pi's list of commands is open.
		await pi.press(..."/wor");
		await pi.settle();
		await pi.press(KEY.enter);
		await pi.settle();
		assert.match(pi.transcript, /Rules of S7:/, "the report");
		await pi.press(KEY.escape);
		await pi.type("/workflow disable");
		assert.ok(!pi.dialogOpen);
		await pi.type("/new");
		assert.ok(!pi.transcript.includes("Session Info"), "pi's commands are back");
	},
);

plainTest("after /reload and after a restart in S7 the selector is there", async () => {
	const pi = await start();
	await pi.script("hi").type("hello");
	await toReflection(pi);
	await pi.press(KEY.escape);
	assert.ok(!pi.dialogOpen);
	await pi.reload();
	assert.ok(pi.slot().some((line) => line.includes(SELECTOR)), "at once, not only when the watch looks");
	await pi.press(KEY.enter);
	await pi.settle();
	assert.equal(pi.state, "S1");

	await toReflection(pi);
	const again = await start({ resume: pi.sessionFile });
	await again.until(SELECTOR);
	assert.ok(again.dialogOpen);
});

specTest(
	"the approval dialog shows the whole request on a small screen, and scrolls",
	[covers("harness.md", "The human approves or denies the request."), covers("harness.md", "The human approves or denies with a single key.")],
	async () => {
		// Another extension's widget takes rows the dialog does not know about, so pi cuts the dialog.
		project.write("../widget.ts", `export default (pi) => pi.on("session_start", (_event, ctx) => ctx.ui.setWidget("todo", ["1", "2", "3", "4", "5", "6", "7", "8"]));`);
		const pi = await start({ rows: 28, columns: 60, before: [join(project.base, "widget.ts")] });
		const command = [...Array.from({ length: 40 }, (_, line) => `echo ${line}`), "touch hidden-end"].join("\n");
		pi.script([call("bash_approved", { command, purpose: "counts", why_safe: "only prints" })], "ok");
		void pi.type("go");
		await pi.until("MORE LINES BELOW");
		const shown = pi.screen().filter((line) => /^(Command: )?echo \d+$/.test(line.trim())).length;
		const drawn = pi.slot().filter((line) => /^(Command: )?echo \d+$/.test(line.trim())).length;
		assert.ok(shown < drawn, `pi has cut the dialog: ${shown} of ${drawn}`);
		assert.ok(pi.screen().some((line) => line.includes("The agent asks to run a shell command")));
		assert.ok(pi.screen().some((line) => line.includes("y approve · n deny")));
		assert.ok(!pi.screen().some((line) => line.includes("hidden-end")));
		await pi.press(...Array.from({ length: 60 }, () => KEY.down));
		for (const words of ["touch hidden-end", "Does: counts", "only prints", "end of the request", "y approve · n deny"]) await pi.until(words);
		assert.ok(!pi.screen().some((line) => line.includes("MORE LINES BELOW")));
		await pi.press(KEY.escape);
		await pi.settle();
		assert.match(pi.lastTool.text, /denied/);
	},
);

plainTest("what the human was typing does not answer the dialog", async () => {
	const pi = await start();
	pi.script([call("bash_approved", { command: "touch approved", purpose: "p", why_safe: "w" })], "ok");
	void pi.type("go");
	await pi.until("y approve · n deny");
	// Letters with short pauses, for longer than one quiet moment has to last.
	for (const letter of "why not yesterday") await pi.press(letter);
	assert.ok(pi.dialogOpen && !project.has("approved"));
	await new Promise((resolve) => setTimeout(resolve, 600));
	await pi.press("y");
	await pi.settle();
	assert.ok(!pi.dialogOpen && project.has("approved"));
});

plainTest("an interrupt takes the open request and the waiting ones off the screen", async () => {
	const pi = await start();
	pi.script([1, 2].map((id) => call("bash_approved", { command: `touch late-${id}`, purpose: "p", why_safe: "w" })), "ok");
	void pi.type("go");
	await pi.until("Command: touch late-1");
	await pi.interrupt();
	await pi.settle();
	assert.ok(!pi.dialogOpen && !pi.screen().some((line) => line.includes("Command: touch late")));
	await pi.press(..."hello");
	assert.equal(pi.editor.getText(), "hello");
	assert.ok(!project.has("late-1") && !project.has("late-2"));
});

plainTest("each of several requests gets a decision of its own, in the order the agent made them", async () => {
	const pi = await start();
	const touch = (name: string) => call("bash_approved", { command: `touch ${name}`, purpose: "p", why_safe: "w" });
	pi.script([touch("one"), touch("two"), touch("three")], "ok");
	void pi.type("go");
	await pi.until("Command: touch one");
	await new Promise((resolve) => setTimeout(resolve, 600));
	// A held key: it repeats every few milliseconds.
	for (let repeat = 0; repeat < 12; repeat += 1) await pi.press("y");
	await pi.until("Command: touch two");
	assert.deepEqual(["one", "two", "three"].map((name) => project.has(name)), [true, false, false]);
	await pi.press(KEY.escape);
	await pi.until("Command: touch three");
	await new Promise((resolve) => setTimeout(resolve, 600));
	await pi.press("y");
	await pi.settle();
	assert.deepEqual(["one", "two", "three"].map((name) => project.has(name)), [true, false, true]);
});

plainTest("after /reload the selector comes back, also when a slow extension lets pi hide it", async () => {
	project.write("../slow.ts", `export default (pi) => pi.on("session_start", () => new Promise((resolve) => setTimeout(resolve, 150)));`);
	const pi = await start({ after: [join(project.base, "slow.ts")] });
	await pi.script("hi").type("hello");
	await toReflection(pi);
	await pi.press(KEY.escape);
	assert.ok(!pi.dialogOpen);
	await pi.reload();
	for (let round = 0; round < 50 && !pi.slot().some((line) => line.includes(SELECTOR)); round += 1) await new Promise((resolve) => setTimeout(resolve, 100));
	assert.ok(pi.slot().some((line) => line.includes(SELECTOR)));
});

plainTest("a command whose word is typed to its end needs one Enter", async () => {
	const pi = await start();
	for (const [text, state] of [["/proceed q", "S5"], ["/proceed n", "S1"]] as const) {
		await pi.press(...text);
		await pi.press(KEY.enter);
		await pi.settle();
		assert.equal(pi.state, state, text);
	}
});

plainTest("a narrow terminal does not break the dialog in pi's regular mode", async () => {
	const pi = await start({ tuiMode: "regular", columns: 24 });
	pi.script([call("bash_approved", { command: "echo a-rather-long-word-that-has-to-wrap-somewhere", purpose: "p", why_safe: "w" })], "ok");
	void pi.type("go");
	for (let round = 0; round < 40 && !pi.dialogOpen; round += 1) await new Promise((resolve) => setTimeout(resolve, 50));
	assert.ok(pi.slot().every((line) => line.length <= 24), pi.slot().join("\n"));
	await pi.press(KEY.escape);
	await pi.settle();
	assert.match(pi.lastTool.text, /denied/);
});

specTest(
	"the reset leaves the conversation on the screen, and adds a line for each text the agent gets",
	[covers("harness.md", "A reset of the model context leaves the transcript unchanged.")],
	async () => {
		const pi = await start({ rows: 60 });
		await pi.script("an early answer").type("an early question");
		await pi.script("the spec").type("/proceed");
		await pi.script(advance("S4"), "the build").type("/proceed");
		assert.equal(pi.state, "S4");
		const screen = pi.screen().join("\n");
		for (const words of ["an early question", "an early answer", "the spec", "the build", "Workflow: S4 (IMPLEMENT), project scope: rules for the agent"]) assert.ok(screen.includes(words), `${words}\n${screen}`);
		assert.ok(!screen.includes("Technical plan for the work"), "the plan does not fill the screen");
	},
);
