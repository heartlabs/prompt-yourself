/** harness.md and the transitions of workflow.md, inside the real pi runtime. */

import assert from "node:assert/strict";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterEach, beforeEach } from "node:test";
import { readStored, writeStored } from "../../src/artifacts/stored-iteration.ts";
import { parseColor } from "@earendil-works/pi-tui";
import { ERROR_COLOUR } from "../../src/harness/badge.ts";
import { FIRING_TEXT, SHELL_TEXT } from "../../src/harness/spec-text.generated.ts";
import { compactSinceReset, RESET_TYPE } from "../../src/pi/section-delivery.ts";
import { call, PiHost, settle, stopAll } from "../support/pi-host.ts";
import { Project } from "../support/project.ts";
import { covers, plainTest, prompts, specTest } from "../support/spec-test.ts";

let project: Project;
beforeEach(() => {
	project = new Project();
});
afterEach(async () => {
	await stopAll();
	project.remove();
});

const advance = (state: string) => [call("workflow_advance", { state })];
const answers = (count: number) => Array.from({ length: count }, (_, index) => `answer ${index}`);

/** Walks to a state by the ordinary route. */
async function walk(pi: PiHost, state: "S2" | "S3" | "S4" | "S5" | "S4Q" | "S6" | "S7"): Promise<void> {
	if (state === "S5" || state === "S4Q") {
		await pi.type("/proceed q");
		if (state === "S4Q") await pi.script("built").type("/proceed");
	} else {
		await pi.script("spec").type("/proceed");
		if (state !== "S2") {
			const steps = state === "S3" ? ["planning"] : state === "S4" ? [advance("S4"), "working"] : [advance("S4"), advance("S6"), "report"];
			await pi.script(...steps).type("/proceed");
		}
		if (state === "S7") await pi.type("/proceed");
	}
	assert.equal(pi.state, state);
}

function alive(pid: number): boolean {
	try {
		return process.kill(pid, 0);
	} catch {
		return false;
	}
}

specTest(
	"every model request carries the state section, and the latest one is the current one",
	[
		covers("harness.md", "The harness injects a dedicated section, the state section, into the model context for every model request."),
		covers("workflow.md", "A message the workflow does not route moves nothing."),
	],
	async () => {
		const pi = await PiHost.start(project);
		await pi.script("a").type("hello");
		await pi.script("b").type("please move on to the next state");
		assert.equal(pi.state, "S1");
		await walk(pi, "S6");
		await pi.type("/workflow improve");
		await pi.script("c").type("hello there");
		await pi.type("/workflow repair");
		await pi.script("d").type("what is broken?");
		assert.deepEqual(
			pi.requests.map((request) => request.sections[0]?.split("\n")[0]),
			["S1 (ALIGN), project", "S1 (ALIGN), project", "S2 (SPEC), project", "S3 (PLAN), project", "S4 (IMPLEMENT), project", "S6 (TEST), project", "S1 (ALIGN), workflow"]
				.map((title) => `# Workflow: ${title} scope`)
				.concat("# Workflow: REPAIR mode"),
		);
		assert.deepEqual(pi.errors, []);
	},
);

specTest(
	"the agent's events: the tool names a destination, the harness finds the decision",
	[
		covers("harness.md", "The agent fires an event through the `workflow_advance` tool.", "The tool takes a destination state, while the event names a decision: the harness maps one to the other."),
		covers("workflow.md", "An event of the transition table names a decision rather than a destination, so two rows may carry the same event."),
		covers("workflow.md", "The transition table above holds the events that act on a scope's state."),
		covers("workflow.md", "**Events** — an event is written `<actor>: <name>`, with the actor `human`, `agent` or `harness`."),
	],
	async () => {
		const pi = await PiHost.start(project);
		await walk(pi, "S3");
		await pi.script(advance("S2"), "stuck").type("go");
		assert.equal(pi.state, "S2");
		await pi.script(advance("S4"), advance("S3"), advance("S4"), advance("S6"), "done").type("/proceed");
		assert.equal(pi.state, "S6");
		await pi.type("/proceed q");
		await pi.script(advance("S6"), "done").type("/proceed");
		assert.equal(pi.state, "S6");
		assert.ok(pi.results("workflow_advance").every((result) => !result.isError));
	},
);

specTest(
	"the human reads about an agent event in the same line as the agent",
	[covers("harness.md", "For every accepted event of any event table, the harness announces the outcome to the human and to the agent.")],
	async () => {
		const pi = await PiHost.start(project);
		await walk(pi, "S6");
		const answers = pi.results("workflow_advance").map(({ text }) => text);
		assert.equal(answers.length, 1, "the reset has taken the one before out of the model context");
		assert.deepEqual(pi.said.slice(-1), answers, "`display` is checked by `said`");
		assert.match(pi.said.at(-2)!, /now S4/);
		for (const line of answers) assert.ok(pi.lastRequest.messages.some(({ text }) => text === line));
	},
);

specTest(
	"an agent event that changes nothing is an error with reason and next steps, and no notification",
	[
		covers("harness.md", "When an agent event changes nothing, the harness returns an error response to the agent on the tool call."),
		covers("harness.md", "The error response states in detail what failed and why, and names suggested next steps."),
		covers("harness.md", "An agent action never triggers a notification."),
	],
	async () => {
		const pi = await PiHost.start(project);
		await pi.script(advance("S4"), advance("S5"), advance("nonsense"), "ok").type("go");
		await walk(pi, "S3");
		await pi.script(advance("S6"), "ok").type("go");
		const results = pi.results("workflow_advance");
		assert.equal(results.length, 4);
		for (const { text, isError } of results) {
			assert.ok(isError && text.startsWith("Nothing changed:"), text);
			assert.match(text, /From here: /);
		}
		assert.match(results[0]!.text, /no row for `agent: plan ready` from S1 \(ALIGN\)/);
		assert.match(results[3]!.text, /no row for `agent: work done` from S3 \(PLAN\).*workflow_advance\(\{ state: "S4" \}\)/);
		assert.equal(pi.state, "S3");
		assert.deepEqual(pi.ui.notifications, []);
	},
);

plainTest("a repair that an agent event sets off reaches the agent as an error and the transcript as a line, without a notification", async () => {
	const pi = await PiHost.start(project);
	await walk(pi, "S3");
	await pi
		.script(async () => {
			writeFileSync(project.paths().stored, "{ broken");
			return advance("S4");
		}, "oh")
		.type("go");
	assert.match(pi.said.at(-1)!, /REPAIR mode/);
	assert.ok(pi.results("workflow_advance")[0]!.isError);
	assert.deepEqual(pi.ui.notifications, []);
	assert.equal(pi.stored.places.project.state, "S3");
});

specTest(
	"the transition message enters the transcript and the model context; a notification enters neither",
	[
		covers("harness.md", "The line enters the transcript and the model context."),
		covers("harness.md", "A notification reaches the human only.", "The notification enters neither the transcript nor the model context."),
		covers("harness.md", "When a human event changes nothing, the harness sends a notification to the human."),
		covers("interface.md", "Everything the harness says, other than a notification, is a message of the harness's own, the transition message included."),
		covers("pi-plugin.md", "The plugin's own messages are displayed custom messages."),
	],
	async () => {
		const pi = await PiHost.start(project);
		await pi.script("hi").type("hello");
		await pi.type("/proceed n");
		await pi.type("/workflow project");
		assert.equal(pi.ui.notifications.length, 2);
		assert.deepEqual(pi.said, []);
		await pi.type("/proceed q");
		assert.equal(pi.said.length, 1);
		await pi.script("ok").type("go on");
		const texts = pi.lastRequest.messages.map(({ text }) => text);
		assert.ok(texts.includes(pi.said[0]!));
		for (const { text } of pi.ui.notifications) assert.ok(!texts.some((each) => each.includes(text)));
	},
);

plainTest("every accepted event, off and on included, is said once, and only once", async () => {
	const pi = await PiHost.start(project);
	const steps: [string, RegExp][] = [
		["/workflow improve", /S1 \(ALIGN\) in the workflow scope/],
		["/workflow project", /S1 \(ALIGN\) in the project scope/],
		["/proceed q", /S5 \(QUICK\)/],
		["/proceed n", /S1 \(ALIGN\)/],
		["/workflow disable", /now off/],
		["/workflow enable", /on again/],
		["/workflow repair", /REPAIR mode/],
	];
	for (const [index, [command, line]] of steps.entries()) {
		await pi.type(command);
		assert.equal(pi.said.length, index + 1, command);
		assert.match(pi.said.at(-1)!, line);
	}
	assert.deepEqual(pi.ui.notifications, []);
	assert.equal(pi.requests.length, 0, "none of them starts a turn");
});

specTest(
	"a human event during a turn is ignored with a notification, and the turn goes on",
	[covers("harness.md", "While a turn runs, the harness ignores every human event except `human: repair`.")],
	async () => {
		const pi = await PiHost.start(project);
		await walk(pi, "S2");
		const commands = ["/proceed", "/proceed q", "/proceed n", "/proceed s", "/workflow improve", "/workflow project", "/workflow disable", "/workflow enable"];
		await pi
			.script(async () => {
				for (const command of commands) await pi.typeDuringTurn(command);
				pi.ui.editorText = "typed meanwhile";
				await pi.pressDuringTurn("super+p");
				return "still here";
			})
			.type("write");
		assert.equal(pi.ui.notifications.length, commands.length + 1);
		for (const { text } of pi.ui.notifications) assert.match(text, /A turn runs/);
		assert.equal(pi.ui.editorText, "typed meanwhile");
		assert.equal(pi.state, "S2");
		assert.equal(pi.said.length, 1);
		assert.equal(pi.session.messages.at(-1)!.role, "assistant");
	},
);

plainTest("repair during a turn takes effect with the next request of the same turn", async () => {
	const pi = await PiHost.start(project);
	await pi
		.script(async () => {
			await pi.typeDuringTurn("/workflow repair");
			return [call("read", { path: "src/code.ts" })];
		}, "I see")
		.type("look");
	assert.match(pi.lastRequest.sections[0]!, /REPAIR mode/);
	assert.ok(pi.lastRequest.tools.includes("bash") && pi.lastRequest.tools.includes("write"));
	assert.ok(pi.lastRequest.messages.some(({ text }) => text === pi.said[0]));
	assert.equal(pi.said.length, 1);
});

plainTest("in a turn that falls into repair mode, no call runs before the model has read about it", async () => {
	const pi = await PiHost.start(project);
	await walk(pi, "S4");
	const touch = (name: string) => call("bash", { command: `touch ${name}` });
	await pi
		.script(async () => {
			writeFileSync(project.paths().stored, "{ broken");
			return [touch("first"), touch("second")];
		}, [touch("third")], "ok")
		.type("go on");
	assert.deepEqual(pi.results("bash").map(({ isError }) => isError), [true, true, false]);
	assert.match(pi.results("bash")[0]!.text, /has entered repair mode/);
	assert.deepEqual(["first", "second", "third"].map((name) => project.has(name)), [false, false, true]);
	assert.equal(pi.said.filter((line) => line.includes("REPAIR")).length, 1);
});

specTest(
	"an interrupt moves nothing",
	[covers("workflow.md", "An interrupt moves nothing either, and the next message is a message like any other.")],
	async () => {
		const pi = await PiHost.start(project);
		await walk(pi, "S3");
		await pi
			.script(async () => {
				void pi.session.abort();
				await settle();
				return "interrupted";
			})
			.type("go");
		assert.equal(pi.state, "S3");
		await pi.script("fine").type("again");
		assert.equal(pi.state, "S3");
		assert.equal(pi.lastRequest.messages.at(-1)!.text, "again");
	},
);

specTest("entering S2, S3 and S4Q starts the agent's work, the other states wait for the human", [covers("harness.md", "When a human event moves a scope's state to `S2`, `S3` or `S4Q`, the harness starts a turn.")], async () => {
	const pi = await PiHost.start(project);
	pi.script(...answers(3));
	await pi.type("/proceed");
	assert.equal(pi.requests.length, 1);
	await pi.type("/proceed");
	assert.equal(pi.requests.length, 2);
	await pi.type("/proceed n");
	await pi.type("/proceed q");
	assert.equal(pi.requests.length, 2);
	await pi.type("/proceed");
	assert.equal(pi.requests.length, 3);
	assert.match(pi.lastRequest.sections[0]!, /S4Q \(QUICK BUILD\)/);
});

specTest(
	"no event changes the system prompt or the tools the agent sees",
	[
		covers("harness.md", "Every harness implements the tools of this file under the names this file gives them."),
		covers("harness.md", "No event changes the system prompt or the tools the agent sees."),
	],
	async () => {
		const pi = await PiHost.start(project);
		await pi.script("x").type("hi");
		await walk(pi, "S7");
		await pi.ui.answer(pi.ui.selects.at(-1)!.options[0]);
		assert.equal(pi.state, "S1");
		await pi.type("/workflow improve");
		await pi.script("x").type("hi");
		await pi.type("/workflow repair");
		await pi.script("x").type("hi");
		const [first, ...later] = pi.requests;
		assert.ok(["write", "edit", "bash", "bash_approved", "workflow_advance", "workflow_state"].every((tool) => first!.tools.includes(tool)));
		assert.ok(!first!.system.includes("# Workflow"));
		assert.equal(later.length, 6);
		for (const request of later) assert.deepEqual([request.tools, request.system], [first!.tools, first!.system]);
	},
);

specTest(
	"a disabled tool is visible, and the harness refuses its calls",
	[covers("harness.md", "A disabled tool stays visible to the agent, and the harness refuses every call of the tool.")],
	async () => {
		const pi = await PiHost.start(project);
		await pi.script([call("write", { path: "src/new.ts", content: "x" }), call("bash", { command: "touch new" })], "ok").type("go");
		assert.ok(pi.requests[0]!.tools.includes("write") && pi.requests[0]!.tools.includes("bash"));
		assert.match(pi.results("write")[0]!.text, /MUST NOT modify any file/);
		assert.match(pi.results("bash")[0]!.text, /bash_approved/);
		assert.ok(!project.has("src/new.ts") && !project.has("new"));
	},
);

const RESET = "The harness has removed the conversation so far.";

specTest(
	"every way from S3 to S4 leaves the plan and the changed specs in the place of the conversation",
	[
		covers("harness.md", "To reset the model context, the harness removes the conversation so far from the model context."),
		covers("harness.md", "In place of the removed conversation, the harness puts the plan and every change to the scope's spec sets since the iteration started."),
		covers("harness.md", "A reset of the model context leaves the transcript unchanged."),
		covers("workflow.md", "**reset context** — the harness resets the model context."),
	],
	async () => {
		let pi = await PiHost.start(project);
		await pi.script("old answer").type("old question");
		await pi.script([call("write", { path: "specs/feature.md", content: "# Feature\n\nNew rule.\n" })], "spec").type("/proceed");
		const contexts = () => pi.lastRequest.messages.map(({ text }) => text);
		assert.ok(contexts().includes("old question") && !contexts().some((text) => text.startsWith(RESET)));
		const entries = pi.entriesOnDisk().length;
		await pi.script([call("write", { path: "PLAN.md", content: "# Plan\n\nFirst plan.\n" })], advance("S4"), "building").type("/proceed");
		const before = pi.entriesOnDisk().slice(0, entries);
		const [reset, section, said, ...more] = contexts();
		assert.ok(reset!.startsWith(RESET) && reset!.includes("First plan.") && reset!.includes("+New rule."), reset);
		assert.match(section!, /S4 \(IMPLEMENT\)/);
		assert.equal(said, pi.said.at(-1));
		assert.deepEqual(more, []);
		assert.ok(before.some((line) => line.includes("old question")), "the session file keeps every entry");

		pi = await pi.restart();
		await pi.script("more").type("go on");
		assert.ok(contexts()[0]!.startsWith(RESET) && !contexts().includes("old question"), "also after a restart");

		await pi.script(advance("S3"), [call("write", { path: "PLAN.md", content: "# Plan\n\nSecond plan.\n" })], advance("S4"), "again").type("the plan is wrong");
		const second = contexts();
		assert.equal(second.length, 3);
		assert.ok(second[0]!.includes("Second plan.") && !second.join().includes("First plan."));
		await pi.script(advance("S6"), "report").type("finish");
		assert.equal(contexts().filter((text) => text.startsWith(RESET)).length, 1, "no other way resets");
		assert.ok(contexts().includes("again"));
		assert.deepEqual(pi.errors, []);
	},
);

specTest(
	"a reset also removes what pi lets no plugin edit: shell commands of the human and summaries",
	[covers("harness.md", "To reset the model context, the harness removes the conversation so far from the model context.")],
	async () => {
		let pi = await PiHost.start(project);
		await pi.script("old answer").type("old question");
		const texts = () => pi.lastRequest.messages.map(({ text }) => text);
		const manager = pi.session.sessionManager;
		manager.appendCompaction("the first summary", manager.getLeafId()!, 100, { readFiles: ["the-old-file.md"], modifiedFiles: [] });
		manager.branchWithSummary(manager.getLeafId()!, "the summary of a branch");
		pi = await pi.restart();
		await pi.script("spec").type("/proceed");
		const shell = () => pi.inProcess(() => pi.session.executeBash("echo from-the-shell"));
		await shell();
		await pi.script([call("write", { path: "PLAN.md", content: "# Plan\n\nFirst plan.\n" })], advance("S4"), "building").type("/proceed");
		const [before, after] = pi.requests.slice(-2).map(({ messages }) => messages.map(({ text }) => text));
		const OLD = [/the first summary/, /the summary of a branch/, /from-the-shell/];
		for (const old of OLD) assert.match(before!.join(), old, "the model has read it until now");
		assert.equal(after!.length, 3, after!.join("\n---\n"));
		assert.ok(after![0]!.startsWith(RESET) && after![0]!.includes("First plan."));
		assert.match(after![1]!, /S4 \(IMPLEMENT\)/);
		assert.deepEqual([pi.state, pi.repair, pi.errors], ["S4", null, []]);

		await shell();
		pi = await pi.restart();
		await pi.script("more").type("go on");
		assert.ok(texts()[0]!.startsWith(RESET), "also after a restart");
		assert.equal(texts().filter((text) => text.includes("from-the-shell")).length, 1, "what comes after the reset stays");

		const long = "long text ".repeat(40_000);
		for (const word of ["one", "two"]) await pi.script(`${word} done`).type(`${word} ${long}`);
		await pi.script("the second summary").inProcess(() => pi.session.compact());
		const asked = pi.lastRequest.messages.map(({ text }) => text).join();
		assert.ok(asked.includes("First plan."));
		for (const old of ["old question", "the first summary", "the summary of a branch"]) assert.ok(!asked.includes(old), old);
		await pi.script("ok").type("after the compaction");
		assert.match(texts().join(), /the second summary/);
		assert.match(texts().join(), /S4 \(IMPLEMENT\)/);
		for (const old of ["old question", "the first summary", "the summary of a branch", "the-old-file.md"]) assert.ok(!texts().join().includes(old), old);
		assert.deepEqual(pi.errors, []);
	},
);

plainTest("a compaction summarizes nothing from before the last reset, also where it splits a turn", () => {
	const row = (content: string, customType?: string) => (customType ? { role: "custom", customType, content } : { role: "user", content });
	const compacted = (messagesToSummarize: unknown[], turnPrefixMessages: unknown[]) => {
		const compaction = { messagesToSummarize, turnPrefixMessages, previousSummary: "before", fileOps: null };
		compactSinceReset(compaction as never);
		const contents = (rows: unknown[]) => (rows as { content: string }[]).map(({ content }) => content);
		return [contents(compaction.messagesToSummarize), contents(compaction.turnPrefixMessages), compaction.previousSummary];
	};
	const [old, reset, later] = [row("old"), row("plan", RESET_TYPE), row("later")];
	assert.deepEqual(compacted([old, later], [later]), [["old", "later"], ["later"], "before"], "no reset, or none in this part");
	assert.deepEqual(compacted([old, reset, later], [later]), [["plan", "later"], ["later"], undefined]);
	assert.deepEqual(compacted([old, reset, old, reset, later], []), [["plan", "later"], [], undefined], "the last one counts");
	assert.deepEqual(compacted([old, reset], [later, reset, later]), [[], ["plan", "later"], undefined]);
});

for (const order of ["extensionsBefore", "extensions"] as const) {
	specTest(
		`a reset holds beside another extension that adds a message at the same moment (${order})`,
		[covers("harness.md", "To reset the model context, the harness removes the conversation so far from the model context.")],
		async () => {
			project.write("../adds.ts", `export default (pi) => pi.on("turn_end", ({ entries }) => ({ entries: [...entries, { type: "custom_message", customType: "other", content: "from elsewhere", display: true }] }));`);
			const pi = await PiHost.start(project, { [order]: [join(project.base, "adds.ts")] });
			await pi.script("spec").type("/proceed");
			await pi.script([call("write", { path: "PLAN.md", content: "# Plan\n\nFirst plan.\n" })], advance("S4"), "building").type("/proceed");
			const texts = pi.lastRequest.messages.map(({ text }) => text);
			assert.ok(texts[0]!.startsWith(RESET) && texts[0]!.includes("First plan."), texts.join("\n---\n"));
			assert.deepEqual([pi.state, pi.repair, pi.errors], ["S4", null, []]);
		},
	);
}

plainTest("the section comes once per change, and again after a compaction", async () => {
	const pi = await PiHost.start(project);
	for (const text of ["one", "two", "three"]) await pi.script("ok").type(text);
	assert.equal(pi.lastRequest.sections.length, 1);
	const { messages } = pi.lastRequest;
	assert.ok(messages.findIndex(({ text }) => text.startsWith("<workflow>")) < messages.findIndex(({ text }) => text === "two"), "it stays where it is");
	const kept = pi.session.sessionManager.getLeafId()!;
	await pi.script("ok").type("four");
	pi.session.sessionManager.appendCompaction("a summary", kept, 100);
	const again = await pi.restart();
	await again.script("ok").type("five");
	assert.equal(again.lastRequest.sections.length, 1);
	assert.match(again.lastRequest.sections[0]!, /S1 \(ALIGN\)/);
});

plainTest("a refused write reaches no file, also beside a transition in the same message", async () => {
	const pi = await PiHost.start(project);
	await walk(pi, "S4");
	await pi
		.script([call("write", { path: "src/a.ts", content: "a" }), call("workflow_advance", { state: "S6" }), call("write", { path: "src/b.ts", content: "b" }), call("bash", { command: "echo c > src/c.ts" })], "report")
		.type("go");
	assert.ok(project.has("src/a.ts") && !project.has("src/b.ts") && !project.has("src/c.ts"));
	await pi.script([call("write", { path: "specs/feature.md", content: "x" })], "no").type("change it");
	assert.equal(project.read("specs/feature.md"), "# Feature\n");
});

specTest(
	"workflow_state returns the state section",
	[covers("harness.md", "The `workflow_state` tool returns the same information as the state section.")],
	async () => {
		const pi = await PiHost.start(project);
		await walk(pi, "S3");
		await pi.script([call("workflow_state", {})], "ok").type("where are we?");
		assert.equal(pi.results("workflow_state")[0]!.text, pi.lastRequest.sections[0]);
	},
);

// ---- Shell approval -----------------------------------------------------------------------------

const request = (command: string) => [call("bash_approved", { command, purpose: "lists the files", why_safe: "it only reads" })];

specTest(
	"bash_approved runs what the human approves with one key, and nothing else",
	[
		covers("harness.md", "The agent names the exact shell command, what the command does, and why the command cannot modify anything outside what the state allows."),
		covers("harness.md", "The human approves or denies the request.", "After the human approves, the harness runs the command.", "The human approves or denies with a single key."),
		covers("harness.md", "In every other state the shell needs approval: the human approves a command before the harness runs the command."),
		covers("pi-plugin.md", "The plugin asks the human to approve every command of that tool."),
	],
	async () => {
		const pi = await PiHost.start(project);
		pi.ui.keys = ["y"];
		await pi.script(request("echo out; echo err >&2"), "ok").type("go");
		assert.match(pi.ui.screens[0]!, /echo out; echo err >&2[\s\S]*lists the files[\s\S]*it only reads/);
		assert.deepEqual(pi.results("bash_approved"), [{ text: "out\nerr", isError: false }]);

		for (const key of ["n", "\u001b"]) {
			pi.ui.keys = ["x", "\r", key];
			await pi.script(request("touch denied"), "ok").type("go");
			assert.match(pi.results("bash_approved").at(-1)!.text, /denied/);
			assert.equal(pi.ui.keys.length, 0, "other keys decide nothing");
		}
		assert.ok(!project.has("denied"));

		pi.ui.keys = ["y"];
		await pi.script(request("exit 3"), "ok").type("go");
		assert.ok(pi.results("bash_approved").at(-1)!.isError && pi.results("bash_approved").at(-1)!.text.includes("Exit code 3"));
	},
);

plainTest("an approved command runs in the shell the human configured for pi", async () => {
	writeFileSync(`${project.agentDir}/settings.json`, JSON.stringify({ shellCommandPrefix: "GREETING=hello" }));
	const pi = await PiHost.start(project);
	pi.ui.keys = ["y"];
	await pi.script(request("echo $GREETING"), "ok").type("go");
	assert.deepEqual(pi.results("bash_approved"), [{ text: "hello", isError: false }]);
});

plainTest("the request shows characters that would hide something", async () => {
	const pi = await PiHost.start(project);
	pi.ui.keys = ["n"];
	await pi.script(request("ls\u001b[2K\rrm -rf x\u202e"), "ok").type("go");
	assert.ok(pi.ui.screens[0]!.includes("ls\\u{1b}[2K\\u{d}rm -rf x\\u{202e}"));
});

plainTest("an interrupt closes an open request, and the agent does not hear that the human denied it", async () => {
	const pi = await PiHost.start(project);
	const typing = pi.script(request("touch late")).type("go");
	while (pi.ui.screens.length === 0) await settle();
	await pi.session.abort();
	await typing;
	assert.ok(!project.has("late"));
	assert.doesNotMatch(pi.results("bash_approved").at(-1)?.text ?? "", /denied/);
});

plainTest("an interrupt ends an approved command with everything it has started", async () => {
	const pi = await PiHost.start(project);
	pi.ui.keys = ["y"];
	const typing = pi.script(request("sleep 60 & echo $! > pid; wait"), "ok").type("go");
	while (!project.has("pid") || project.read("pid") === "") await settle();
	const child = Number(project.read("pid"));
	process.kill(child, 0);
	const interrupted = Date.now();
	await pi.session.abort();
	await typing;
	for (let round = 0; round < 100 && alive(child); round += 1) await new Promise((resolve) => setTimeout(resolve, 20));
	assert.ok(!alive(child) && Date.now() - interrupted < 10_000);
	assert.doesNotMatch(pi.results("bash_approved").at(-1)?.text ?? "", /denied/);
});

specTest(
	"the agent reads the rules on firing and on the shell request in the tools' descriptions",
	[prompts("workflow.md#Gates", ...FIRING_TEXT), prompts("harness.md", ...SHELL_TEXT.flatMap((rule) => rule.split(/ (?=\*Example:\*)/)))],
	async () => {
		const pi = await PiHost.start(project);
		const about = (tool: string) => pi.session.getAllTools().find(({ name }) => name === tool)!.description;
		for (const rule of SHELL_TEXT) assert.ok(about("bash_approved").includes(rule), rule);
		for (const rule of FIRING_TEXT) assert.ok(about("workflow_advance").includes(rule), rule);
	},
);

specTest(
	"a tool of another extension is disabled in a read-only state, unless it declares that it only reads",
	[
		covers("workflow.md#S1 ALIGN", "The agent MUST NOT modify any file, including a spec."),
		covers("harness.md", "Where the shell needs approval, the harness disables every other tool, except to modify the files the state allows."),
	],
	async () => {
		project.write("../extension.ts", `export default (pi) => {
			const tool = (name, annotations) => pi.registerTool({ name, label: name, description: name, parameters: { type: "object", properties: {} }, annotations,
				execute: async () => ({ content: [{ type: "text", text: name + " ran" }], details: undefined }) });
			tool("writer", { readOnlyHint: false }); tool("reader", { readOnlyHint: true }); tool("silent", undefined);
		};`);
		const pi = await PiHost.start(project, { extensions: [`${project.base}/extension.ts`] });
		const ran = (name: string) => pi.results(name).map(({ isError }) => !isError);
		await pi.script([call("writer", {}), call("reader", {}), call("silent", {})], "ok").type("go");
		assert.deepEqual([ran("writer"), ran("reader"), ran("silent")], [[false], [true], [false]]);
		assert.match(pi.results("silent")[0]!.text, /S1 \(ALIGN\): silent is disabled here, because it is not declared read-only/);
		await walk(pi, "S4Q");
		await pi.script([call("writer", {}), call("silent", {})], "ok").type("go");
		assert.deepEqual([ran("writer"), ran("silent")], [[false, true], [false, true]]);
		assert.equal(pi.ui.screens.length, 0, "the human is never asked");
	},
);

// ---- Persistence and repair ---------------------------------------------------------------------

specTest(
	"scope, states and iterations survive a restart in every state",
	[
		covers("harness.md", "A session's current scope and the session's state in each scope survive a restart of the harness and a restart of the device."),
		covers("harness.md", "A crash, a restart, a lost session and a scope switch leave the open iteration open."),
	],
	async () => {
		for (const state of ["S2", "S3", "S4", "S5", "S4Q", "S6", "S7"] as const) {
			project.remove();
			project = new Project();
			let pi = await PiHost.start(project);
			await pi.script("hi").type("hello");
			await walk(pi, state);
			if (state === "S7") await pi.ui.answer("switch to the workflow scope");
			else await pi.type("/workflow improve");
			await pi.script("w").type("/proceed");
			const { current, places } = pi.stored;
			assert.equal(places.project.state, state);
			const open = [readStored(project.paths().stored), readStored(project.paths("workflow").stored)];

			pi = await pi.restart();
			assert.deepEqual([pi.stored.current, pi.stored.places], [current, places], state);
			assert.deepEqual([readStored(project.paths().stored), readStored(project.paths("workflow").stored)], open);
			assert.equal(pi.repair, null, state);
			assert.match(pi.ui.border().line, /S2 \(SPEC · WORKFLOW\)$/);
			await pi.type("/workflow project");
			assert.equal(pi.state, state);
			await pi.stop();
		}
	},
);

specTest(
	"repair mode lives in the memory of the process: a restart ends it and the session goes on where it was",
	[
		covers("harness.md", "The harness keeps repair mode in memory, per harness process.", "A restart ends repair mode."),
		covers("harness.md", "When repair mode ends, the session resumes its current scope in the state the session holds there."),
	],
	async () => {
		let pi = await PiHost.start(project);
		await walk(pi, "S3");
		const { places } = pi.stored;
		await pi.type("/workflow repair");
		assert.equal(pi.repair, "");
		assert.ok(["bash", "edit", "write", "read"].every((tool) => pi.tools.includes(tool)));
		await pi.script([call("write", { path: "workflow/src/fix.ts", content: "fix" }), call("write", { path: "src/fix.ts", content: "fix" })], "fixed").type("fix it");
		assert.ok(project.has("workflow/src/fix.ts") && project.has("src/fix.ts"));
		pi = await pi.restart();
		assert.equal(pi.repair, null);
		assert.deepEqual(pi.stored.places, places);
		assert.match(pi.ui.border().line, /S3 \(PLAN\)$/);

		await pi.type("/workflow repair");
		await pi.reload();
		assert.equal(pi.repair, null, "/reload restarts the plugin");
		assert.equal(pi.state, "S3");
	},
);

plainTest("repair mode belongs to one session: a new one starts without it, the old one still has it", async () => {
	const pi = await PiHost.start(project);
	await pi.script("hi").type("hello");
	const file = pi.sessionFile;
	await pi.type("/workflow repair");
	await pi.newSession();
	assert.equal(pi.repair, null);
	await pi.switchTo(file);
	assert.equal(pi.repair, "");
});

plainTest("trouble at the start of a session leads to repair mode at once", async () => {
	mkdirSync(dirname(project.paths().stored), { recursive: true });
	writeFileSync(project.paths().stored, "{ broken");
	const pi = await PiHost.start(project);
	assert.match(pi.said[0]!, /REPAIR mode.*not valid JSON/);
	assert.match(pi.ui.border().line, / REPAIR$/);
	rmSync(project.paths().stored);
	const again = await pi.script("x").type("ok").then(() => pi.restart());
	assert.equal(again.repair, null);
});

plainTest("a lost owner is a case for repair mode, and the owner's iteration stays open", async () => {
	const owner = await PiHost.start(project);
	await walk(owner, "S2");
	const file = owner.sessionFile;
	await owner.stop();
	rmSync(file);
	const pi = await PiHost.start(project);
	await pi.type("/proceed s");
	assert.match(pi.said[0]!, /REPAIR mode.*does not hold that session/);
	assert.equal(pi.ui.notifications.length, 1, "the event itself changed nothing");
	assert.equal(readStored(project.paths().stored).open?.id, 1);
});

plainTest("two processes: the second is blocked, then free as soon as the first is done", async () => {
	const first = await PiHost.start(project);
	const second = await PiHost.start(project);
	await walk(first, "S2");
	await second.type("/proceed");
	assert.equal(second.state, "S1");
	assert.match(second.ui.notifications[0]!.text, /alignment gate refuses.*MUST NOT be a blocked session/);
	assert.deepEqual(second.ui.border().styles[0]!.style, { fg: parseColor(ERROR_COLOUR), bold: true });
	await first.type("/proceed n");
	await second.script("spec").type("/proceed");
	assert.equal(second.state, "S2");
	assert.equal(readStored(project.paths().stored).open?.id, 2);
});

specTest(
	"go to owner opens the owning session, which says so",
	[covers("harness.md", "takes the human to the session that owns the current scope's open iteration")],
	async () => {
		const owner = await PiHost.start(project);
		await walk(owner, "S3");
		const { sessionId, sessionFile } = owner.session;
		await owner.stop();
		const pi = await PiHost.start(project);
		await pi.script("hi").type("hello");
		await pi.type("/proceed s");
		assert.deepEqual([pi.session.sessionId, pi.sessionFile], [sessionId, sessionFile]);
		assert.equal(pi.state, "S3");
		assert.match(pi.said.at(-1)!, /this session owns iteration 1 of the project scope\. Now S3 \(PLAN\)/);
		assert.equal(pi.said.length, 3, "two transitions and the arrival");
		assert.deepEqual(pi.errors, []);
		await pi.type("/proceed s");
		assert.equal(pi.ui.notifications.at(-1)!.tone, "warning");
	},
);

plainTest("go to owner works in the workflow scope, and does not switch the scope of a session that has moved on", async () => {
	const owner = await PiHost.start(project);
	await owner.type("/workflow improve");
	await walk(owner, "S2");
	const { sessionId } = owner.session;
	await owner.type("/workflow project");
	await owner.stop();
	const pi = await PiHost.start(project);
	await pi.type("/workflow improve");
	await pi.type("/proceed s");
	assert.equal(pi.session.sessionId, sessionId);
	assert.equal(pi.stored.current, "project");
	assert.match(pi.said.at(-1)!, /owns iteration 1 of the workflow scope.*\/workflow improve/);
});

plainTest("a fork is a new session: S1, the owner keeps the iteration, the tools stay known", async () => {
	const pi = await PiHost.start(project);
	await walk(pi, "S3");
	const leaf = pi.session.sessionManager.getLeafId()!;
	await pi.fork(leaf);
	assert.equal(pi.state, "S1");
	assert.equal(pi.repair, null);
	assert.deepEqual(pi.stored.tools.sort(), ["bash", "edit", "read", "write"]);
	await pi.type("/proceed");
	assert.match(pi.ui.notifications.at(-1)!.text, /blocked session/);
});

plainTest("the stored state of an unknown kind is a case for repair mode", async () => {
	const pi = await PiHost.start(project);
	await pi.script("hi").type("hello");
	pi.session.sessionManager.appendCustomEntry("workflow-session", { sessionId: pi.session.sessionId, current: "project", places: {}, tools: [] });
	const again = await pi.restart();
	assert.match(again.said.at(-1)!, /REPAIR mode.*stored state cannot be interpreted/);
	await again.script("oh").type("what now?");
	assert.match(again.lastRequest.sections[0]!, /state unknown/);
});

plainTest("an iteration nobody can explain leads the open session to repair at the next request", async () => {
	const pi = await PiHost.start(project);
	await walk(pi, "S3");
	writeStored(project.paths().stored, { open: null, lastId: 1 });
	await pi.script("hm").type("go on");
	assert.match(pi.lastRequest.sections[0]!, /REPAIR mode[\s\S]*no iteration is open/);
	assert.equal(pi.said.filter((line) => line.includes("REPAIR")).length, 1);
});
