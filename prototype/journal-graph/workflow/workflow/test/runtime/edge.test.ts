/** Combinations of pi's own features with the workflow that went wrong once, or nearly. */

import assert from "node:assert/strict";
import { chmodSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach } from "node:test";
import { readStored } from "../../src/artifacts/stored-iteration.ts";
import { call, PiHost, settle, stopAll } from "../support/pi-host.ts";
import { Project } from "../support/project.ts";
import { covers, plainTest, specTest } from "../support/spec-test.ts";

let project: Project;
beforeEach(() => {
	project = new Project();
});
afterEach(async () => {
	await stopAll();
	project.remove();
});

const CONFIGURED = ["bash", "edit", "read", "write"];

specTest(
	"going back in the conversation leaves the tools of the state the session is in",
	[covers("pi-plugin.md", "Where the shell needs approval, the agent runs a command through a shell tool called `bash_approved`."), covers("interface.md", "The agent gets back exactly the tools the human configured.")],
	async () => {
		const pi = await PiHost.start(project);
		const points: string[] = [];
		const mark = () => points.push(pi.session.sessionManager.getLeafId()!);
		await pi.script("hi").type("hello");
		mark();
		await pi.script("spec").type("/proceed");
		await pi.script([call("workflow_advance", { state: "S4" })], "work").type("/proceed");
		mark();
		await pi.script([call("workflow_advance", { state: "S3" })], "plan").type("wrong plan");
		assert.equal(pi.state, "S3");
		const inS3 = pi.tools;
		for (const point of points) {
			await pi.inProcess(() => pi.session.navigateTree(point, { summarize: false }));
			assert.deepEqual(pi.tools, inS3);
		}
		await pi.type("/workflow disable");
		for (const point of points) {
			await pi.inProcess(() => pi.session.navigateTree(point, { summarize: false }));
			assert.deepEqual(pi.tools, CONFIGURED);
		}
	},
);

specTest(
	"a session in repair mode can be turned on again after the instance was turned off elsewhere",
	[covers("interface.md", "`/workflow enable` turns the workflow back on.")],
	async () => {
		const pi = await PiHost.start(project);
		await pi.script("hi").type("hello");
		const file = pi.sessionFile;
		await pi.type("/workflow repair");
		await pi.newSession();
		await pi.type("/workflow disable");
		await pi.switchTo(file);
		assert.deepEqual(pi.tools, CONFIGURED);
		await pi.type("/workflow enable");
		assert.match(pi.said.at(-1)!, /on again, in REPAIR mode/);
		assert.match(pi.ui.border().line, / REPAIR$/);
	},
);

specTest(
	"a tool the human configures anew arrives with /reload, whatever state the workflow is in",
	[covers("pi-plugin.md", "The plugin never disables a read-only tool the human configured.")],
	async () => {
		const pi = await PiHost.start(project);
		await pi.script("hi").type("hello");
		await pi.reload();
		assert.deepEqual([...pi.stored.tools].sort(), CONFIGURED, "nothing new");
		assert.ok(pi.tools.includes("workflow_advance"), "governed");
		writeFileSync(join(project.agentDir, "settings.json"), JSON.stringify({ defaultTools: ["+grep"] }));
		await pi.reload();
		assert.deepEqual([...pi.stored.tools].sort(), [...CONFIGURED, "grep"].sort());
		await pi.type("/workflow disable");
		assert.deepEqual(pi.tools, [...CONFIGURED, "grep"].sort());
		await pi.reload();
		assert.deepEqual([...pi.stored.tools].sort(), [...CONFIGURED, "grep"].sort());
		assert.ok(pi.tools.includes("workflow_advance"), "governed");
	},
);

plainTest("the owner session open in two terminals: the one left behind notices and does no damage", async () => {
	const first = await PiHost.start(project);
	await first.script("spec").type("/proceed");
	const second = await PiHost.start(project);
	await second.type("/proceed s");
	assert.equal(second.session.sessionId, first.session.sessionId);
	await second.script([call("write", { path: "PLAN.md", content: "# Plan — iteration 1\n\nThe plan.\n" })], [call("workflow_advance", { state: "S4" })], "work").type("/proceed");
	assert.equal(second.state, "S4");

	await first.type("/proceed");
	assert.match(first.said.at(-1)!, /REPAIR mode.*another pi process has this session open/);
	assert.match(project.read("PLAN.md"), /The plan\./);
	assert.equal(second.repair, null);
	await second.script("go on").type("continue");
	assert.match(second.lastRequest.sections[0]!, /S4 \(IMPLEMENT\)/);

	const again = await first.restart();
	assert.deepEqual([again.repair, again.state], [null, "S4"]);
});

plainTest("/reload goes on from where another process has moved the session", async () => {
	const first = await PiHost.start(project);
	await first.script("spec").type("/proceed");
	const second = await PiHost.start(project);
	await second.script("plan").type("/proceed s");
	await second.script("plan").type("/proceed");
	assert.equal(second.state, "S3");
	await first.reload();
	assert.deepEqual([first.repair, first.state], [null, "S3"]);
	await second.script("ok").type("hello");
	assert.equal(second.repair, null);
});

plainTest("a session whose state cannot be stored starts in repair mode, not without the workflow", async () => {
	const pi = await PiHost.start(project);
	await pi.script("hi").type("hello");
	chmodSync(pi.sessionFile, 0o444);
	try {
		await pi.reload();
		assert.match(pi.repair ?? "", /could not be stored/);
		assert.match(pi.ui.border().line, / REPAIR$/);
	} finally {
		chmodSync(pi.sessionFile, 0o644);
	}
});

specTest(
	"the agent does not act in S7, whoever starts its turn",
	[covers("workflow.md", "The agent MUST NOT act in `S7`."), covers("workflow.md", "`S7` routes no chat.")],
	async () => {
		project.write("../extension.ts", `export default (pi) => pi.registerCommand("poke", { description: "", handler: async (words) =>
			words === "user" ? pi.sendUserMessage("do something") : pi.sendMessage({ customType: "poke", content: "do something", display: true }, { triggerTurn: true }) });`);
		const pi = await PiHost.start(project, { extensions: [join(project.base, "extension.ts")] });
		await pi.type("/proceed q");
		await pi.script([call("workflow_advance", { state: "S6" })], "done").type("/proceed");
		await pi.type("/proceed");
		assert.equal(pi.state, "S7");
		for (const kind of ["user", "message"]) {
			await pi.script([call("write", { path: "acted", content: kind })], "done").type(`/poke ${kind}`);
			assert.equal(pi.session.messages.filter(({ role }) => role === "toolResult").length, 1, `${kind}: only the step to S6`);
		}
		assert.ok(!project.has("acted"));
	},
);

plainTest("in print mode a command waits for the turn it starts", async () => {
	const pi = await PiHost.start(project, { mode: "print", env: "1" });
	pi.script("spec written");
	await pi.inProcess(() => pi.session.prompt("/proceed"));
	assert.equal(pi.requests.length, 1);
	assert.ok(pi.session.isIdle);
	assert.equal(pi.session.messages.at(-1)!.role, "assistant");
});

plainTest("an owner file that holds another session, or nothing readable, leads to repair mode", async () => {
	const owner = await PiHost.start(project);
	await owner.script("spec").type("/proceed");
	const file = owner.sessionFile;
	await owner.stop();
	for (const content of ["", "garbage\n", `${JSON.stringify({ type: "session", id: "someone-else" })}\n`]) {
		writeFileSync(file, content);
		const pi = await PiHost.start(project);
		await pi.type("/proceed s");
		assert.match(pi.said.at(-1)!, /REPAIR mode.*does not hold that session/);
		assert.equal(pi.ui.notifications.length, 1);
		assert.deepEqual(pi.errors, []);
		assert.equal(readStored(project.paths().stored).open?.id, 1);
	}
});

plainTest("a cancelled switch to the owner changes nothing, and nothing announces it later", async () => {
	project.write("../extension.ts", `let first = true;
		export default (pi) => pi.on("session_before_switch", () => { const cancel = first; first = false; return { cancel }; });`);
	const owner = await PiHost.start(project);
	await owner.script("spec").type("/proceed");
	const { sessionFile } = owner;
	await owner.stop();
	const pi = await PiHost.start(project, { extensions: [join(project.base, "extension.ts")] });
	const { sessionId } = pi.session;
	await pi.type("/proceed s");
	assert.equal(pi.session.sessionId, sessionId);
	assert.match(pi.ui.notifications.at(-1)!.text, /changed nothing: the switch to the other session was cancelled/);
	await pi.switchTo(sessionFile);
	assert.equal(pi.state, "S2");
	assert.ok(!pi.said.some((line) => line.includes("this session owns")));
});

specTest(
	"the key moves nothing for as long as its message waits for a turn, and works again once the message is gone",
	[covers("interface.md", "While a message the key sent waits for its turn, the harness treats the turn as running.")],
	async () => {
		// Another extension thinks about each message first, and takes some of them for itself.
		project.write("../slow.ts", `export default (pi) => pi.on("input", async ({ text }) => {
			await new Promise((resolve) => (globalThis.goOn = resolve));
			if (text.startsWith("mine")) return { action: "handled" };
		});`);
		const pi = await PiHost.start(project, { extensions: [join(project.base, "slow.ts")] });
		const goOn = () => (globalThis as unknown as { goOn: () => void }).goOn();

		await pi.script("spec").press("super+p", "my answer");
		await pi.press("super+p");
		assert.equal(pi.state, "S2", "the second press skips no state");
		assert.match(pi.ui.notifications.at(-1)!.text, /turn/);
		goOn();
		await pi.idle();
		assert.deepEqual([pi.state, pi.requests.length], ["S2", 1]);

		await pi.press("super+p", "mine");
		assert.equal(pi.state, "S3");
		await pi.press("super+p");
		assert.match(pi.ui.notifications.at(-1)!.text, /turn/);
		const refusals = pi.ui.notifications.length;
		goOn();
		await pi.idle();
		assert.equal(pi.requests.length, 1, "no turn has started");
		await pi.press("super+p");
		assert.equal(pi.ui.notifications.length, refusals + 1);
		assert.doesNotMatch(pi.ui.notifications.at(-1)!.text, /turn/, "the gate of S3 answers, no longer the turn");
		assert.deepEqual(pi.errors, []);
	},
);

plainTest("a message that pi puts off, because another extension still works on the last turn, also counts as waiting", async () => {
	project.write("../slow.ts", `export default (pi) => pi.on("agent_settled", () => new Promise((resolve) => (globalThis.goOn = resolve)));`);
	const pi = await PiHost.start(project, { extensions: [join(project.base, "slow.ts")] });
	const goOn = () => (globalThis as unknown as { goOn: () => void }).goOn();
	/** pi has answered `count` requests, and the other extension has not finished with the last one. */
	const answered = async (count: number) => {
		for (let round = 0; round < 50 && (pi.requests.length < count || !pi.session.isIdle); round += 1) await settle();
		assert.deepEqual([pi.requests.length, pi.session.isIdle], [count, true]);
	};
	await pi.script("spec").pressDuringTurn("super+p");
	await answered(1);
	assert.equal(pi.state, "S2");
	await pi.script("planning").press("super+p", "good spec");
	await pi.press("super+p");
	assert.deepEqual([pi.state, pi.requests.length], ["S3", 1]);
	assert.match(pi.ui.notifications.at(-1)!.text, /turn/);
	goOn();
	await answered(2);
	assert.ok(pi.lastRequest.messages.some(({ text }) => text === "good spec"));
	goOn();
	await settle();
	assert.deepEqual(pi.errors, []);

	// The same in the other scope, but this time the message fails when its turn has come.
	await pi.type("/workflow improve");
	await pi.script("spec").pressDuringTurn("super+p");
	await answered(3);
	const { state } = pi.session.agent;
	const { model } = state;
	state.model = undefined as never;
	await pi.press("super+p", "lost");
	assert.equal(pi.state, "S3");
	await pi.press("super+p");
	assert.match(pi.ui.notifications.at(-1)!.text, /turn/);
	goOn();
	await settle();
	state.model = model;
	assert.match(pi.errors.join(), /No model selected/);
	assert.equal(pi.requests.length, 3);
	await pi.press("super+p");
	assert.doesNotMatch(pi.ui.notifications.at(-1)!.text, /turn/, "the gate of S3 answers, no longer the turn");
});

plainTest("a message that cannot be sent holds the key up no longer", async () => {
	const pi = await PiHost.start(project);
	const { session } = pi;
	const model = session.agent.state.model;
	session.agent.state.model = undefined as never;
	await pi.press("super+p", "my answer");
	assert.equal(pi.state, "S2");
	assert.match(pi.errors.splice(0).join(), /send_user_message/);
	session.agent.state.model = model;
	await pi.script("planning").press("super+p", "again");
	assert.equal(pi.state, "S3");
	assert.equal(pi.requests.length, 1);
});

plainTest("the owner session in repair mode says so on arrival", async () => {
	const pi = await PiHost.start(project);
	await pi.script("spec").type("/proceed");
	await pi.type("/workflow repair");
	await pi.newSession();
	await pi.type("/proceed s");
	assert.match(pi.said.at(-1)!, /this session owns iteration 1 of the project scope\. Now in REPAIR mode/);
	assert.ok(!pi.said.at(-1)!.includes("S2"));
});

plainTest("in rpc the selector opens once, and an answer that comes after the session was left does nothing", async () => {
	const pi = await PiHost.start(project, { mode: "rpc" });
	await pi.type("/proceed q");
	await pi.script([call("workflow_advance", { state: "S6" })], "report").type("/proceed");
	await pi.type("/proceed");
	for (const typed of ["hello?", "/proceed", "hello??"]) await pi.type(typed);
	assert.equal(pi.ui.selects.length, 1);
	await pi.newSession();
	await pi.ui.answer("back to aligning");
	assert.deepEqual([pi.state, pi.said, pi.errors], ["S1", [], []]);
});

plainTest("in rpc a scope switch in S7 replaces the open selector by the other scope's", async () => {
	const pi = await PiHost.start(project, { mode: "rpc" });
	const reflect = async () => {
		await pi.type("/proceed q");
		await pi.script([call("workflow_advance", { state: "S6" })], "done").type("/proceed");
		await pi.type("/proceed");
	};
	await reflect();
	await pi.type("/workflow improve");
	assert.equal(pi.ui.openSelects, 0);
	await reflect();
	await pi.type("/workflow project");
	assert.equal(pi.ui.openSelects, 1);
	assert.deepEqual(pi.ui.selects.at(-1)!.options, ["back to aligning", "switch to the workflow scope"]);
	assert.match(pi.ui.selects.at(-1)!.title, /project scope/);
	await pi.type("/workflow improve");
	assert.equal(pi.ui.openSelects, 1);
	assert.deepEqual(pi.ui.selects.at(-1)!.options, ["back to aligning", "switch to the project scope"]);
});

specTest(
	"tools the human changes while the workflow is off stay the human's",
	[covers("interface.md", "The agent gets back exactly the tools the human configured.")],
	async () => {
		const pi = await PiHost.start(project);
		await pi.script("hi").type("hello");
		await pi.type("/workflow disable");
		pi.session.setActiveToolsByName(["read", "edit"]);
		await pi.type("/workflow enable");
		assert.ok(pi.tools.includes("workflow_advance") && !pi.tools.includes("write"));
		await pi.type("/workflow disable");
		assert.deepEqual(pi.tools, ["edit", "read"]);
		await pi.type("/workflow enable");
		const again = await pi.restart();
		await again.type("/workflow disable");
		assert.deepEqual(again.tools, ["edit", "read"]);
	},
);

plainTest("the workflow turned off in rpc takes the open selector away", async () => {
	const pi = await PiHost.start(project, { mode: "rpc" });
	await pi.type("/proceed q");
	await pi.script([call("workflow_advance", { state: "S6" })], "done").type("/proceed");
	await pi.type("/proceed");
	assert.equal(pi.ui.openSelects, 1);
	await pi.type("/workflow disable");
	assert.equal(pi.ui.openSelects, 0);
});

plainTest("the agent's tools in repair mode say that no event but repair acts", async () => {
	const pi = await PiHost.start(project);
	await pi.type("/workflow repair");
	await pi.script([call("workflow_advance", { state: "S9" })], [call("workflow_advance", { state: "S2" })], "ok").type("go");
	for (const { text, isError } of pi.results("workflow_advance")) assert.ok(isError && /refuses every event but `human: repair`/.test(text), text);
	assert.equal(pi.results("workflow_advance").length, 2);
});

plainTest("a list of tools without the workflow's own is pointed out to the human", async () => {
	const pi = await PiHost.start(project, { tools: ["read", "edit"] });
	assert.match(pi.ui.notifications[0]!.text, /leaves out workflow_advance, workflow_state, bash_approved/);
	assert.deepEqual(pi.tools, ["edit", "read"]);
});
