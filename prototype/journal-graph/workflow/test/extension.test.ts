/**
 * End-to-end tests of the plugin against a fake ExtensionAPI.
 * These run the real handlers, the real iteration record file and the real transitions.
 */

import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import {
	consumeFocus,
	markClosed,
	markFocus,
	readIterationRecord,
	recordPathFor,
	takeIterationRecord,
	tracePathFor,
} from "../src/iteration-record.ts";
import workflowExtension from "../src/extension.ts";
import { clearScratch } from "../src/artifacts.ts";
import { ADVANCE_TOOL, GATED_SHELL_TOOL, READ_TOOLS, STATE_TOOL, statePrompt } from "../src/machine.ts";

const STATUS = "workflow";

/** The definitions pi registers, whether or not they are active. */
const REGISTERED_TOOLS = [
	"read",
	"bash",
	"powershell",
	"edit",
	"write",
	"grep",
	"find",
	"ls",
	"codemode",
	"tool_search",
];

interface Note {
	message: string;
	type?: string;
}

interface SessionState {
	entries: unknown[];
	notes: Note[];
	statuses: Record<string, string | undefined>;
	aborts: number;
	switches: string[];
	/** What sits in the editor: the only thing the `/proceed` key may speak as the human. */
	editorText: string;
	editorFactory?: ((tui: any, theme: any, keybindings: any) => {
		renderBottomBorder(width: number, hidden: number): string;
	}) | undefined;
	idle: boolean;
	idleWaits: number;
}

function newSessionState(): SessionState {
	return {
		entries: [],
		notes: [],
		statuses: {},
		aborts: 0,
		switches: [],
		editorText: "",
		idle: true,
		idleWaits: 0,
	};
}

interface ExecOutcome {
	stdout: string;
	stderr: string;
	code: number;
	killed: boolean;
	truncated: boolean;
}

function harness(root: string) {
	const commands = new Map<string, { handler: (args: string, ctx: any) => Promise<void> }>();
	const tools = new Map<string, any>();
	const handlers = new Map<string, ((event: any, ctx: any) => unknown)[]>();
	let active = ["read", "edit", "write", "bash", "grep", "find", "ls"];
	const messages: { content: string; options?: { triggerTurn?: boolean; deliverAs?: string } }[] = [];
	/** Messages the plugin sent as the human. Empty except where the editor was handed over. */
	const userMessages: { content: unknown; options?: { deliverAs?: string } }[] = [];
	/** Every message in order, so "the human's message is last" is testable. */
	const sent: string[] = [];
	const shortcuts = new Map<string, { description?: string; handler: (ctx: any) => Promise<void> | void }>();
	const execCalls: { command: string; args: string[]; cwd?: string }[] = [];
	let execOutcome: ExecOutcome = { stdout: "", stderr: "", code: 0, killed: false, truncated: false };

	const pi = {
		on(event: string, handler: (event: any, ctx: any) => unknown) {
			handlers.set(event, [...(handlers.get(event) ?? []), handler]);
		},
		registerCommand(name: string, options: any) {
			commands.set(name, options);
		},
		registerTool(tool: any) {
			tools.set(tool.name, tool);
		},
		registerShortcut(key: string, options: any) {
			shortcuts.set(key, options);
		},
		appendEntry(customType: string, data?: unknown) {
			current?.entries.push({ type: "custom", customType, data });
		},
		getActiveTools: () => [...active],
		setActiveTools(names: string[]) {
			active = [...names];
		},
		// pi registers every built-in definition, active or not (`createAllToolDefinitions`),
		// while only `read`, `bash`, `edit`, `write` are active by default. Reporting them all
		// here is what makes a plugin that wrongly activates them visible to the tests.
		getAllTools: () => REGISTERED_TOOLS.map((name) => ({ name })),
		getCommands: () => [],
		sendMessage(message: { content: string }, options?: { triggerTurn?: boolean; deliverAs?: string }) {
			messages.push({ content: message.content, options });
			sent.push(`custom:${options?.triggerTurn ?? false}`);
		},
		// The plugin may speak as the human only by carrying the editor text (see `sendHumanText`),
		// so the harness records the message instead of refusing the call: the tests assert what
		// was said and that nothing else ever is.
		sendUserMessage(content: unknown, options?: { deliverAs?: string }) {
			userMessages.push({ content, options });
			sent.push("user");
		},
		async exec(command: string, args: string[], options?: { cwd?: string }) {
			execCalls.push({ command, args, cwd: options?.cwd });
			return execOutcome;
		},
	} as unknown as ExtensionAPI;

	// `current` is the session whose ctx handlers are running.
	let current: SessionState | null = null;
	workflowExtension(pi);

	function ctxFor(opts: {
		sessionId: string;
		sessionDir: string;
		sessionFile: string;
		state: SessionState;
		selectAnswers?: (string | undefined)[];
		confirmAnswer?: boolean;
		mode?: "tui" | "rpc" | "json" | "print";
	}): any {
		const selectQueue = [...(opts.selectAnswers ?? [])];
		return {
			ui: {
				notify(message: string, type?: string) {
					opts.state.notes.push({ message, type });
				},
				setStatus(key: string, text: string | undefined) {
					opts.state.statuses[key] = text;
				},
				getEditorText() {
					return opts.state.editorText;
				},
				setEditorText(text: string) {
					opts.state.editorText = text;
				},
				async select() {
					return selectQueue.shift();
				},
				async confirm() {
					return opts.confirmAnswer ?? true;
				},
				async input() {
					return undefined;
				},
				editor: async () => undefined,
				custom: async () => undefined,
				setEditorComponent(factory: unknown) {
					opts.state.editorFactory = factory as SessionState["editorFactory"];
				},
				getEditorComponent() {
					return opts.state.editorFactory;
				},
				theme: { fg: (text: string) => text, style: (text: string) => text, colors: {} },
			},
			mode: opts.mode ?? "tui",
			hasUI: (opts.mode ?? "tui") === "tui" || opts.mode === "rpc",
			cwd: root,
			isIdle: () => opts.state.idle,
			abort() {
				opts.state.aborts += 1;
			},
			async waitForIdle() {
				opts.state.idleWaits += 1;
				opts.state.idle = true;
			},
			hasPendingMessages: () => false,
			sessionManager: {
				getSessionId: () => opts.sessionId,
				getSessionDir: () => opts.sessionDir,
				getSessionFile: () => opts.sessionFile,
				getEntries: () => opts.state.entries,
			},
			async switchSession(path: string) {
				opts.state.switches.push(path);
				return { cancelled: false };
			},
		};
	}

	async function fire(event: string, payload: any, ctx: any): Promise<any> {
		let result: unknown;
		for (const handler of handlers.get(event) ?? []) result = await handler(payload, ctx);
		return result;
	}

	return {
		commands,
		tools,
		get active() {
			return active;
		},
		set active(names: string[]) {
			active = names;
		},
		get messages() {
			return messages;
		},
		get userMessages() {
			return userMessages;
		},
		get sent() {
			return sent;
		},
		get shortcuts() {
			return shortcuts;
		},
		get execCalls() {
			return execCalls;
		},
		setExecResult(outcome: Partial<ExecOutcome>) {
			execOutcome = { ...execOutcome, ...outcome };
		},
		async sessionStart(ctx: any, reason: "startup" | "reload" | "new" | "resume" | "fork" = "startup") {
			const state = (ctx as any).__state as SessionState;
			current = state;
			await fire("session_start", { type: "session_start", reason, cwd: root }, ctx);
		},
		async command(args: string, ctx: any) {
			current = (ctx as any).__state as SessionState;
			const command = commands.get("proceed");
			assert.ok(command, "/proceed is registered");
			await command.handler(args, ctx);
		},
		/** Press one of the registered keys. */
		async shortcut(key: string, ctx: any) {
			current = (ctx as any).__state as SessionState;
			const shortcut = shortcuts.get(key);
			assert.ok(shortcut, `${key} is registered`);
			await shortcut.handler(ctx);
		},
		async workflow(args: string, ctx: any) {
			current = (ctx as any).__state as SessionState;
			const command = commands.get("workflow");
			assert.ok(command, "/workflow is registered");
			await command.handler(args, ctx);
		},
		async input(text: string, ctx: any, source: "interactive" | "rpc" | "extension" = "interactive") {
			current = (ctx as any).__state as SessionState;
			return fire(
				"input",
				{ type: "input", text, source, streamingBehavior: undefined },
				ctx,
			);
		},
		async toolCall(toolName: string, input: Record<string, unknown>, ctx: any) {
			return fire("tool_call", { type: "tool_call", toolName, input, toolCallId: "call-1" }, ctx);
		},
		async advance(ctx: any, params: { state?: string } = {}) {
			const tool = tools.get(ADVANCE_TOOL);
			assert.ok(tool, "workflow_advance is registered");
			return tool.execute("adv-1", params, undefined, undefined, ctx);
		},
		async context(messages: any[], ctx: any) {
			current = (ctx as any).__state as SessionState;
			return fire("context_with_system", { type: "context_with_system", messages }, ctx);
		},
		async workflowState(ctx: any) {
			const tool = tools.get(STATE_TOOL);
			assert.ok(tool, "workflow_state is registered");
			return tool.execute("st-1", {}, undefined, undefined, ctx);
		},
		async runGated(command: string, ctx: any) {
			const tool = tools.get(GATED_SHELL_TOOL);
			assert.ok(tool, "bash_approved is registered");
			return tool.execute(
				"sh-1",
				{ command, purpose: "inspect", why_safe: "read-only" },
				undefined,
				undefined,
				ctx,
			);
		},
		toolDescription(name: string) {
			return tools.get(name)?.description as string | undefined;
		},
		ctxFor: (opts: Parameters<typeof ctxFor>[0]) => {
			const ctx = ctxFor(opts);
			(ctx as any).__state = opts.state;
			return ctx;
		},
	};
}

let root: string;

function setup(sessionId = "session-a", stateName?: string) {
	const agentDir = join(root, ".pi-agent");
	const sessionDir = join(agentDir, "sessions", "--repo--");
	const h = harness(root);
	const state = newSessionState();
	const ctx = h.ctxFor({
		sessionId,
		sessionDir,
		sessionFile: join(sessionDir, `${sessionId}.jsonl`),
		state,
	});
	return {
		h,
		ctx,
		state,
		sessionDir,
		recordPath: recordPathFor(sessionDir, "project"),
		workflowRecordPath: recordPathFor(sessionDir, "workflow"),
		sessionId,
	};
}

async function resume(h: ReturnType<typeof harness>, opts: {
	sessionId: string;
	sessionDir: string;
	state: SessionState;
	previous: Record<string, string>;
}) {
	const ctx = h.ctxFor({
		sessionId: opts.sessionId,
		sessionDir: opts.sessionDir,
		sessionFile: join(opts.sessionDir, `${opts.sessionId}.jsonl`),
		state: opts.state,
	});
	for (const [state] of Object.entries(opts.previous)) {
		opts.state.entries.push({ type: "custom", customType: "workflow-state", data: { state } });
	}
	await h.sessionStart(ctx, "resume");
	return ctx;
}

function lastStateOf(state: SessionState): string | undefined {
	const entries = state.entries.filter(
		(e) => (e as { customType?: string }).customType === "workflow-state",
	) as { data?: { state?: string } }[];
	return entries.at(-1)?.data?.state;
}

const ANSI = /\u001b\[[0-9;]*m/g;

/** Render the badge exactly as pi would: through the editor factory we installed. */
/** State part of the drawn badge, ignoring the disambiguating word ("S3 (PLAN)" → "S3"). */
function stateOf(state: SessionState): string | undefined {
	const text = badge(state);
	if (text === undefined) return undefined;
	return text.split(" ")[0] ?? text;
}

function badge(state: SessionState): string | undefined {
	if (!state.editorFactory) return undefined;
	const tui = { requestRender() {}, } as any;
	const editorTheme = { borderColor: (text: string) => text } as any;
	const keybindings = {} as any;
	const editor = state.editorFactory(tui, editorTheme, keybindings);
	const line = editor.renderBottomBorder(60, 0).replace(ANSI, "");
	const text = line.trim();
	if (text.replace(/─/g, "").trim() === "") return undefined;
	return text.replace(/─+/g, "").trim();
}

const TEMPLATE_BODY = "Skeleton.\n\n## Steps\n\n## Verification\n";

beforeEach(() => {
	root = mkdtempSync(join(tmpdir(), "wf-ext-"));
	// The plugin writes PLAN.md from this template when an iteration starts.
	mkdirSync(join(root, "workflow", "templates"), { recursive: true });
	writeFileSync(join(root, "workflow", "templates", "PLAN.md"), TEMPLATE_BODY, "utf8");
});

afterEach(() => {
	delete process.env.PI_WORKFLOW;
	rmSync(root, { recursive: true, force: true });
});

/** Collect what the plugin writes straight to stderr (its headless notice). */
async function captureStderr<T>(run: () => Promise<T>): Promise<{ result: T; output: string }> {
	const chunks: string[] = [];
	const original = process.stderr.write.bind(process.stderr);
	(process.stderr as { write: unknown }).write = (chunk: unknown) => {
		chunks.push(String(chunk));
		return true;
	};
	try {
		return { result: await run(), output: chunks.join("") };
	} finally {
		(process.stderr as { write: unknown }).write = original;
	}
}

describe("session start", () => {
	test("a fresh session is IDLE with the full tool set minus our tools", async () => {
		const { h, ctx, state } = setup();
		await h.sessionStart(ctx);
		assert.equal(stateOf(state), "IDLE");
		assert.ok(!h.active.includes("bash"), "IDLE has no direct shell");
		assert.ok(h.active.includes(GATED_SHELL_TOOL), "IDLE uses the gated shell");
		assert.ok(h.active.includes(STATE_TOOL), "IDLE can ask for the state");
		assert.ok(!h.active.includes("edit"), "IDLE may not edit");
	});
});

describe("headless modes", () => {
	function printSession() {
		const parts = setup("session-a");
		const ctx = parts.h.ctxFor({
			sessionId: "session-a",
			sessionDir: parts.sessionDir,
			sessionFile: join(parts.sessionDir, "session-a.jsonl"),
			state: parts.state,
			mode: "print",
		});
		return { ...parts, ctx };
	}

	test("print mode does nothing unless asked, and says so once", async () => {
		const { h, ctx, state, recordPath } = printSession();
		const before = [...h.active];
		const { output } = await captureStderr(async () => {
			await h.sessionStart(ctx);
			await h.sessionStart(ctx, "reload");
		});

		assert.deepEqual(h.active, before, "tool set is left exactly as configured");
		assert.ok(!h.active.includes(GATED_SHELL_TOOL), "no gated shell");
		assert.ok(!h.active.includes(STATE_TOOL), "no state tool");
		assert.equal(state.editorFactory, undefined, "no badge editor");
		assert.equal(existsSync(recordPath), false, "no iteration record file is created");
		assert.equal(
			output,
			"[workflow] inactive in headless mode (print); set PI_WORKFLOW=1 to enable it.\n",
			"exactly one line, however many starts fire",
		);
	});

	test("PI_WORKFLOW=1 turns it on for that invocation", async () => {
		process.env.PI_WORKFLOW = "1";
		const { h, ctx, recordPath } = printSession();
		const { output } = await captureStderr(async () => {
			await h.sessionStart(ctx);
			await h.command("", ctx); // S1
			await h.command("", ctx); // S2, takes the iteration record
		});

		assert.equal(output, "", "nothing to warn about");
		assert.ok(h.active.includes(GATED_SHELL_TOOL), "governed as usual");
		assert.ok(h.active.includes(STATE_TOOL));
		assert.equal(readIterationRecord(recordPath)?.sessionId, "session-a");
	});

	test("rpc has dialogs, so it is not headless", async () => {
		const parts = setup("session-a");
		const ctx = parts.h.ctxFor({
			sessionId: "session-a",
			sessionDir: parts.sessionDir,
			sessionFile: join(parts.sessionDir, "session-a.jsonl"),
			state: parts.state,
			mode: "rpc",
		});
		const { output } = await captureStderr(() => parts.h.sessionStart(ctx));

		assert.equal(output, "");
		assert.ok(parts.h.active.includes(GATED_SHELL_TOOL));
	});
});

describe("walking the workflow", () => {
	test("IDLE → S1 → S2 and the iteration record is taken", async () => {
		const { h, ctx, state, recordPath } = setup();
		await h.sessionStart(ctx);

		await h.command("", ctx);
		assert.equal(stateOf(state), "S1");
		assert.ok(!h.active.includes("edit"), "S1 may not edit");
		assert.ok(!h.active.includes("bash"), "S1 has no direct shell");
		assert.ok(h.active.includes(GATED_SHELL_TOOL), "S1 has the gated shell");

		await h.command("", ctx);
		assert.equal(stateOf(state), "S2");
		assert.equal(takeIterationRecord(recordPath, "someone-else", "/x", "S2", 1).ok, false, "iteration record is held");
		assert.ok(h.active.includes("edit"), "S2 may write the spec");
	});

	test("S2 → S3 → S4 → S6 with agent-owned advance", async () => {
		const { h, ctx, state } = setup();
		await h.sessionStart(ctx);
		await h.command("", ctx); // S1
		await h.command("", ctx); // S2
		await h.command("", ctx); // S3
		assert.equal(stateOf(state), "S3");
		assert.ok(h.active.includes(ADVANCE_TOOL), "S3 may advance");
		await h.command("", ctx);
		assert.match(state.notes.at(-1)?.message ?? "", /no forward step/);

		await h.advance(ctx);
		assert.equal(stateOf(state), "S4");
		assert.ok(h.active.includes("bash"), "S4 has free shell");
		assert.ok(!h.active.includes(GATED_SHELL_TOOL), "S4 does not need the gated tool");

		await h.advance(ctx);
		assert.equal(stateOf(state), "S6");
		assert.ok(!h.active.includes(ADVANCE_TOOL), "S6 is human-only");
	});

	test("/proceed n from S3 releases the iteration record and aborts the turn", async () => {
		const { h, ctx, state, recordPath } = setup();
		await h.sessionStart(ctx);
		await h.command("", ctx);
		await h.command("", ctx);
		await h.command("", ctx); // S3
		state.idle = false;

		await h.command("n", ctx);
		assert.equal(stateOf(state), "S1");
		assert.equal(state.aborts, 1);
		assert.equal(takeIterationRecord(recordPath, "other", "/x", "S2", 1).ok, true, "iteration record was released");
	});

	test("S3 → S1 on the agent's own decision keeps the iteration open", async () => {
		const { h, ctx, state, recordPath } = setup();
		await h.sessionStart(ctx);
		await h.command("", ctx);
		await h.command("", ctx);
		await h.command("", ctx); // S3

		const result = await h.advance(ctx, { state: "S1" });
		assert.equal(stateOf(state), "S1");
		assert.equal(result.isError, undefined);
		assert.match(result.content[0].text, /iteration stays open/);
		assert.equal(
			takeIterationRecord(recordPath, "other", "/x", "S2", 1).ok,
			false,
			"S1 is a pause, not the end of the iteration",
		);
		assert.equal(readIterationRecord(recordPath)?.state, "S1", "the iteration record records where the session is");
		assert.ok(!h.active.includes("edit"), "S1 may not edit");
	});

	test("S4 → S3 keeps the iteration record and only the plan is editable again", async () => {
		const { h, ctx, state, recordPath } = setup();
		await h.sessionStart(ctx);
		await h.command("", ctx);
		await h.command("", ctx);
		await h.command("", ctx);
		await h.advance(ctx); // S4

		const result = await h.advance(ctx, { state: "S3" });
		assert.equal(stateOf(state), "S3");
		assert.match(result.content[0].text, /Moved back from S4 to S3/);
		assert.equal(
			takeIterationRecord(recordPath, "other", "/x", "S2", 1).ok,
			false,
			"moving inside S2–S6 keeps the iteration record",
		);
		assert.ok(!h.active.includes("bash"), "S3 has no free shell");

		// The agent can take the same edge again in the other direction.
		await h.advance(ctx, { state: "S4" });
		assert.equal(stateOf(state), "S4");
	});

	test("a target that is not an edge is refused and changes nothing", async () => {
		const { h, ctx, state } = setup();
		await h.sessionStart(ctx);
		await h.command("", ctx);
		await h.command("", ctx);
		await h.command("", ctx); // S3

		const result = await h.advance(ctx, { state: "S6" });
		assert.equal(result.isError, true);
		assert.match(result.content[0].text, /cannot move S3 to "S6"/);
		assert.equal(stateOf(state), "S3");
	});

	test("S6 → S5 → S4 keeps the iteration open", async () => {
		const { h, ctx, state, recordPath } = setup();
		await h.sessionStart(ctx);
		await h.command("", ctx);
		await h.command("", ctx);
		await h.command("", ctx);
		await h.advance(ctx);
		await h.advance(ctx); // S6

		await h.command("q", ctx); // S5
		assert.equal(stateOf(state), "S5");
		assert.equal(
			takeIterationRecord(recordPath, "other", "/x", "S4", 1).ok,
			false,
			"S5 reached from S6 is still inside S2–S6 and keeps the iteration record",
		);

		await h.command("", ctx); // S4
		assert.equal(stateOf(state), "S4");
	});

	test("a quick pass from IDLE takes no iteration record, so it can run beside an iteration", async () => {
		const iteration = setup("session-a");
		await iteration.h.sessionStart(iteration.ctx);
		await iteration.h.command("", iteration.ctx); // S1
		await iteration.h.command("", iteration.ctx); // S2, iteration 1
		assert.equal(readIterationRecord(iteration.recordPath)?.iterationId, 1);

		const quick = setup("session-b");
		await quick.h.sessionStart(quick.ctx);
		await quick.h.command("q", quick.ctx); // B → S5 via G0: nothing is taken
		assert.equal(stateOf(quick.state), "S5");
		assert.equal(badge(quick.state), "S5 (QUICK · NO ITERATION)");
		assert.equal(readIterationRecord(quick.recordPath)?.sessionId, "session-a", "the iteration keeps its iteration record");

		await quick.h.command("", quick.ctx); // S4, still without an iteration record
		assert.equal(stateOf(quick.state), "S4");
		assert.equal(badge(quick.state), "S4 (IMPLEMENT · NO ITERATION)");
		const refused = await quick.h.advance(quick.ctx, { state: "S3" });
		assert.equal(refused.isError, true, "without an iteration there is no way back to planning");
		assert.match(refused.content[0].text, /holds no iteration/);

		await quick.h.advance(quick.ctx); // S6
		assert.equal(stateOf(quick.state), "S6");
		assert.equal(badge(quick.state), "S6 (TEST · NO ITERATION)");

		// A third session is still blocked in S1 by the iteration.
		const blocked = setup("session-c");
		await blocked.h.sessionStart(blocked.ctx);
		await blocked.h.command("", blocked.ctx); // S1
		await blocked.h.command("", blocked.ctx); // cannot start an iteration
		assert.equal(badge(blocked.state), "S1 (ALIGN)");
		assert.match(blocked.state.notes.at(-1)?.message ?? "", /Blocked: session/);

		// Abandoning the quick pass releases nothing: it never held anything.
		await quick.h.command("n", quick.ctx);
		assert.equal(stateOf(quick.state), "S1");
		assert.equal(readIterationRecord(quick.recordPath)?.sessionId, "session-a");
	});

	test("a quick pass from S1 keeps the iteration it arrived with", async () => {
		const h = setup("session-a");
		await h.h.sessionStart(h.ctx);
		await h.h.command("", h.ctx); // S1
		await h.h.command("", h.ctx); // S2, iteration 1
		await h.h.command("", h.ctx); // S3
		await h.h.advance(h.ctx, { state: "S1" }); // G4, the iteration stays open
		assert.equal(stateOf(h.state), "S1");

		await h.h.command("q", h.ctx); // S5, keeping the open iteration
		assert.equal(stateOf(h.state), "S5");
		assert.equal(readIterationRecord(h.recordPath)?.iterationId, 1, "the pass keeps the iteration");
	});

	test("a quick pass from S1 takes no record when none is open", async () => {
		const h = setup("session-a");
		await h.h.sessionStart(h.ctx);
		await h.h.command("", h.ctx); // IDLE → S1, no iteration opened
		assert.equal(stateOf(h.state), "S1");

		await h.h.command("q", h.ctx);
		assert.equal(stateOf(h.state), "S5");
		assert.equal(badge(h.state), "S5 (QUICK · NO ITERATION)");
		assert.equal(readIterationRecord(h.recordPath)?.iterationId, undefined);
	});

	test("a human gate starts a turn, an agent gate does not", async () => {
		const { h, ctx, state } = setup();
		await h.sessionStart(ctx);

		await h.command("", ctx); // IDLE → S1: a notice, the agent waits for the human
		assert.equal(h.messages.length, 1);
		assert.match(h.messages[0]?.content ?? "", /S1 \(ALIGN\)/);
		assert.equal(h.messages[0]?.options?.triggerTurn, false);

		await h.command("", ctx); // S1 → S2
		assert.equal(h.messages.length, 2);
		assert.match(h.messages[1]?.content ?? "", /S2 \(SPEC\)/);
		assert.equal(h.messages[1]?.options?.triggerTurn, true);

		await h.command("", ctx); // S2 → S3
		assert.equal(h.messages.length, 3);
		assert.match(h.messages[2]?.content ?? "", /S3 \(PLAN\)/);

		await h.advance(ctx); // S3 → S4, inside the running turn
		assert.equal(badge(state), "S4 (IMPLEMENT)", "an iteration is not a quick pass");
		await h.advance(ctx); // S4 → S6
		assert.equal(badge(state), "S6 (TEST)");
		assert.equal(h.messages.length, 3, "agent-owned moves do not notify");
	});

	test("S5 → S4 hands the agreed change over", async () => {
		const { h, ctx, state } = setup();
		await h.sessionStart(ctx);
		await h.command("q", ctx); // IDLE → S5
		assert.equal(h.messages.length, 1, "S5 is a conversation: a notice, not a turn");
		assert.equal(h.messages[0]?.options?.triggerTurn, false);
		// No iteration record: the badge says the pass has nothing behind it.
		assert.equal(badge(state), "S5 (QUICK · NO ITERATION)");
		await h.command("", ctx); // S5 → S4
		assert.equal(h.messages.length, 2);
		assert.match(h.messages[1]?.content ?? "", /S4 \(IMPLEMENT\)/);
		assert.equal(h.messages[1]?.options?.triggerTurn, true);
		assert.equal(badge(state), "S4 (IMPLEMENT · NO ITERATION)");
	});

	test("S7 opens the selector and honours its answer", async () => {
		const { h, ctx, state } = setup();
		await h.sessionStart(ctx);
		for (const _ of [0, 1, 2]) await h.command("", ctx); // S3
		await h.advance(ctx);
		await h.advance(ctx); // S6

		const selectorCtx = h.ctxFor({
			sessionId: "session-a",
			sessionDir: (ctx as any).sessionManager.getSessionDir(),
			sessionFile: "f",
			state,
			selectAnswers: ["Work on the workflow"],
		});
		(state.entries as unknown[]).push({ type: "custom", customType: "workflow-state", data: { state: "S6" } });
		await h.command("", selectorCtx); // S6 → S7 → selector → the workflow scope, still IDLE
		await new Promise((resolve) => setTimeout(resolve, 10));
		assert.equal(badge(state), "IDLE (WORKFLOW)", "the selector switches; it does not start a turn");
	});
});

describe("chat", () => {
	test("a message in IDLE starts the next round and reaches the agent", async () => {
		const { h, ctx, state } = setup();
		await h.sessionStart(ctx);
		const result = await h.input("let's do X", ctx);
		assert.equal(stateOf(state), "S1");
		assert.equal(result, undefined, "message passes through");
	});

	test("a message in S2 stays in S2 and aborts no turn", async () => {
		const { h, ctx, state, recordPath } = setup();
		await h.sessionStart(ctx);
		await h.command("", ctx);
		await h.command("", ctx); // S2
		state.idle = false;
		const aborts = state.aborts;
		await h.input("why did you word it like that?", ctx);
		assert.equal(stateOf(state), "S2", "chat does not take the work back");
		assert.equal(state.aborts, aborts, "a message aborts nothing");
		assert.equal(readIterationRecord(recordPath)?.state, "S2", "the iteration keeps running");
	});

	test("a message in S3 and S4 is conversation too", async () => {
		const { h, ctx, state } = setup();
		await h.sessionStart(ctx);
		await h.command("", ctx);
		await h.command("", ctx);
		await h.command("", ctx); // S3
		await h.input("how is the plan going?", ctx);
		assert.equal(stateOf(state), "S3");
		await h.advance(ctx); // S4
		await h.input("and now?", ctx);
		assert.equal(stateOf(state), "S4");
	});

	test("S7 swallows typed text", async () => {
		const { h, ctx, state } = setup();
		await h.sessionStart(ctx);
		await resume(h, {
			sessionId: "session-a",
			sessionDir: (ctx as any).sessionManager.getSessionDir(),
			state,
			previous: { S7: "S7" },
		});
		const result = await h.input("hello", ctx);
		assert.equal(result?.action, "handled");
	});
});

describe("the proceed key", () => {
	test("both keys are registered, with one description and one handler", () => {
		const { h } = setup();
		const keys = [...h.shortcuts.keys()].sort();
		assert.deepEqual(keys, ["ctrl+alt+p", "super+p"]);
		const [first, second] = keys.map((key) => h.shortcuts.get(key));
		assert.ok(first?.description, "a description, so /hotkeys can list it");
		assert.equal(first.description, second?.description, "the same words for both");
		assert.equal(first.handler, second?.handler, "the same handler for both");
	});

	test("the editor text travels with the move and is the agent's last input", async () => {
		const { h, ctx, state } = setup();
		await h.sessionStart(ctx);
		await h.command("", ctx); // IDLE → S1
		state.editorText = "  my intent is X\n";
		await h.shortcut("super+p", ctx);

		assert.equal(stateOf(state), "S2");
		assert.equal(h.userMessages.length, 1, "exactly one message from the human");
		assert.equal(h.userMessages[0]?.content, "  my intent is X\n", "their own words, unchanged");
		assert.match(h.messages.at(-1)?.content ?? "", /S2 \(SPEC\)/);
		assert.equal(h.messages.at(-1)?.options?.triggerTurn, false, "the workflow's line starts nothing");
		assert.deepEqual(h.sent.slice(-2), ["custom:false", "user"], "the line first, the human's message last");
		assert.equal(state.editorText, "", "handed over, so the editor is empty");
	});

	test("an empty editor is plain /proceed", async () => {
		const { h, ctx, state } = setup();
		await h.sessionStart(ctx);
		await h.command("", ctx); // S1
		state.editorText = "   \n\t";
		await h.shortcut("super+p", ctx);

		assert.equal(stateOf(state), "S2");
		assert.equal(h.userMessages.length, 0, "nothing to say");
		assert.equal(state.editorText, "   \n\t", "and nothing taken from the editor");
		assert.equal(h.messages.at(-1)?.options?.triggerTurn, true, "the handover line starts the turn, as always");
	});

	test("typing /proceed does not consume the editor", async () => {
		const { h, ctx, state } = setup();
		await h.sessionStart(ctx);
		await h.command("", ctx); // S1
		state.editorText = "an unfinished thought";
		await h.command("", ctx); // typed, not the key

		assert.equal(stateOf(state), "S2");
		assert.equal(h.userMessages.length, 0, "the command speaks for itself");
		assert.equal(state.editorText, "an unfinished thought", "the editor stays the human's");
	});

	test("a state with no forward step keeps the text where it is", async () => {
		const { h, ctx, state } = setup();
		await h.sessionStart(ctx);
		for (let step = 0; step < 3; step += 1) await h.command("", ctx); // S3
		state.editorText = "keep me";
		await h.shortcut("ctrl+alt+p", ctx);

		assert.equal(stateOf(state), "S3");
		assert.match(state.notes.at(-1)?.message ?? "", /no forward step/);
		assert.equal(h.userMessages.length, 0);
		assert.equal(state.editorText, "keep me");
	});

	test("S6 → S7 keeps the text: S7 owns its input", async () => {
		const { h, ctx, state } = setup();
		await h.sessionStart(ctx);
		await h.command("", ctx);
		await h.command("", ctx);
		await h.command("", ctx);
		await h.advance(ctx); // S4
		await h.advance(ctx); // S6
		state.editorText = "a note for the selector";
		await h.shortcut("super+p", ctx);

		assert.equal(stateOf(state), "S7");
		assert.equal(h.userMessages.length, 0, "S7 swallows chat, so nothing is said on its behalf");
		assert.equal(state.editorText, "a note for the selector");
		assert.equal(h.messages.at(-1)?.options?.triggerTurn, false, "the notice starts nothing");
	});

	test("mid-turn it refuses and sends nothing", async () => {
		const { h, ctx, state } = setup();
		await h.sessionStart(ctx);
		await h.command("", ctx); // S1
		state.editorText = "not yet";
		state.idle = false;
		await h.shortcut("super+p", ctx);

		assert.equal(stateOf(state), "S1");
		assert.match(state.notes.at(-1)?.message ?? "", /mid-turn/);
		assert.equal(h.userMessages.length, 0);
		assert.equal(state.editorText, "not yet");
	});

	test("IDLE → S1: the notice stays a notice, the human's message starts the turn", async () => {
		const { h, ctx, state } = setup();
		await h.sessionStart(ctx);
		state.editorText = "let us fix the badge";
		await h.shortcut("ctrl+alt+p", ctx);

		assert.equal(stateOf(state), "S1");
		assert.equal(h.userMessages.length, 1);
		assert.equal(h.userMessages[0]?.content, "let us fix the badge");
		assert.equal(h.messages.at(-1)?.options?.triggerTurn, false, "the notice is not the go");
		assert.deepEqual(h.sent.slice(-2), ["custom:false", "user"]);
	});

	test("text that looks like a command is delivered as text", async () => {
		const { h, ctx, state } = setup();
		await h.sessionStart(ctx);
		await h.command("", ctx); // S1
		state.editorText = "/proceed q";
		await h.shortcut("super+p", ctx);

		assert.equal(stateOf(state), "S2", "one advance, not two");
		assert.equal(h.userMessages.length, 1);
		assert.equal(h.userMessages[0]?.content, "/proceed q", "verbatim");
	});
});

describe("state change notices", () => {
	test("/proceed n writes a notice and starts no turn", async () => {
		const { h, ctx, state } = setup();
		await h.sessionStart(ctx);
		for (const _ of [0, 1, 2]) await h.command("", ctx); // S3
		const before = h.messages.length;
		await h.command("n", ctx);
		assert.equal(stateOf(state), "S1");
		assert.equal(h.messages.length, before + 1);
		assert.match(h.messages.at(-1)?.content ?? "", /S1 \(ALIGN\)/);
		assert.equal(h.messages.at(-1)?.options?.triggerTurn, false);
	});

	test("S6 → S7 is a notice, and the way back to IDLE writes nothing", async () => {
		const { h, ctx, state } = setup();
		await h.sessionStart(ctx);
		for (const _ of [0, 1, 2]) await h.command("", ctx); // S3
		await h.advance(ctx);
		await h.advance(ctx); // S6

		const selectorCtx = h.ctxFor({
			sessionId: "session-a",
			sessionDir: (ctx as any).sessionManager.getSessionDir(),
			sessionFile: "f",
			state,
			selectAnswers: ["Back to idle"],
		});
		const before = h.messages.length;
		await h.command("", selectorCtx); // S6 → S7 → the selector → IDLE
		await new Promise((resolve) => setTimeout(resolve, 10));
		assert.equal(stateOf(state), "IDLE");
		assert.equal(h.messages.length, before + 1, "one line for S7, none for IDLE");
		assert.match(h.messages.at(-1)?.content ?? "", /S7 \(NOTES\)/);
		assert.equal(h.messages.at(-1)?.options?.triggerTurn, false);
	});

	test("/proceed q from S6 writes a notice and starts no turn", async () => {
		const { h, ctx, state } = setup();
		await h.sessionStart(ctx);
		for (const _ of [0, 1, 2]) await h.command("", ctx); // S3
		await h.advance(ctx);
		await h.advance(ctx); // S6
		const before = h.messages.length;
		await h.command("q", ctx); // S6 → S5, the bug found while testing
		assert.equal(stateOf(state), "S5");
		assert.equal(h.messages.length, before + 1);
		assert.match(h.messages.at(-1)?.content ?? "", /S5 \(QUICK\)/);
		assert.equal(h.messages.at(-1)?.options?.triggerTurn, false);
	});

	test("a switch into a conversation state is a notice, not a turn", async () => {
		const { h, ctx, state } = setup();
		await h.sessionStart(ctx);
		await h.command("q", ctx); // project S5
		const before = h.messages.length;
		await h.workflow("improve", ctx); // workflow IDLE: nothing written at all
		assert.equal(h.messages.length, before, "an idle workflow scope writes no line");
		await h.workflow("project", ctx); // back into project S5
		assert.equal(stateOf(state), "S5");
		assert.equal(h.messages.length, before + 1);
		assert.match(h.messages.at(-1)?.content ?? "", /Switched to the project scope, still in S5/);
		assert.equal(h.messages.at(-1)?.options?.triggerTurn, false);
	});
});

describe("permissions", () => {
	test("edit is scoped per state", async () => {
		const { h, ctx, state } = setup();
		await h.sessionStart(ctx);
		await h.command("", ctx); // S1
		assert.equal((await h.toolCall("edit", { path: "specs/x.md" }, ctx))?.block, true, "S1: nothing");

		await h.command("", ctx); // S2
		assert.equal(await h.toolCall("edit", { path: "specs/x.md" }, ctx), undefined, "S2: any spec ok");
		assert.equal(await h.toolCall("write", { path: "specs/new.md" }, ctx), undefined, "S2: may create");
		assert.equal((await h.toolCall("edit", { path: "specs/deep/y.md" }, ctx))?.block, true, "S2: top level only");
		assert.equal((await h.toolCall("edit", { path: "specs/notes.txt" }, ctx))?.block, true, "S2: .md only");
		assert.equal((await h.toolCall("edit", { path: "src/a.ts" }, ctx))?.block, true, "S2: nothing else");
		assert.equal((await h.toolCall("write", { path: "PLAN.md" }, ctx))?.block, true, "S2: not the plan");

		await h.command("", ctx); // S3
		assert.equal(await h.toolCall("edit", { path: "PLAN.md" }, ctx), undefined, "S3: plan ok");
		assert.equal((await h.toolCall("edit", { path: "specs/x.md" }, ctx))?.block, true, "S3: not the spec");

		await h.advance(ctx); // S4
		assert.equal(await h.toolCall("edit", { path: "src/a.ts" }, ctx), undefined, "S4: anything");
		void state;
	});

	test("bash is blocked outside S4/S8 and allowed inside", async () => {
		const { h, ctx } = setup();
		await h.sessionStart(ctx);
		await h.command("", ctx); // S1
		assert.equal((await h.toolCall("bash", { command: "ls" }, ctx))?.block, true);
		assert.match((await h.toolCall("bash", { command: "ls" }, ctx))?.reason ?? "", /bash_approved/);
	});

	test("S8 is limited to the workflow directory", async () => {
		const { h, ctx, state } = setup();
		await h.sessionStart(ctx);
		await resume(h, {
			sessionId: "session-a",
			sessionDir: (ctx as any).sessionManager.getSessionDir(),
			state,
			previous: { S8: "S8" },
		});
		assert.equal(await h.toolCall("edit", { path: "workflow/src/x.ts" }, ctx), undefined);
		assert.equal((await h.toolCall("edit", { path: "src/x.ts" }, ctx))?.block, true);
	});
});

describe("the tool set is not polluted", () => {
	test("registered tools that pi leaves inactive stay inactive", async () => {
		const { h, ctx } = setup();
		await h.sessionStart(ctx);
		for (const tool of ["powershell", "codemode", "tool_search"]) {
			assert.ok(!h.active.includes(tool), `${tool} is registered but not active`);
		}

		await h.command("", ctx); // S1
		await h.command("", ctx); // S2
		assert.ok(!h.active.includes("codemode"), "a transition does not switch it on");
		assert.ok(h.active.includes("edit"), "the user's own tools are kept");
		assert.ok(!h.active.includes("powershell"));
	});

	test("powershell is never active and a call to it is refused, even where the shell is free", async () => {
		const { h, ctx } = setup();
		h.active = [...h.active, "powershell"]; // as if the human's config listed it
		await h.sessionStart(ctx);
		assert.ok(!h.active.includes("powershell"), "removed at session start");

		await h.command("", ctx); // S1
		await h.command("", ctx); // S2
		await h.command("", ctx); // S3
		await h.advance(ctx); // S4: the shell is free
		assert.ok(h.active.includes("bash"), "bash is free here");
		assert.ok(!h.active.includes("powershell"), "powershell is not");

		const result = await h.toolCall("powershell", { command: "ls" }, ctx);
		assert.equal(result?.block, true);
		assert.match(result?.reason ?? "", /never enabled/);
	});
});

describe("read-only discovery", () => {
	/** pi's own default selection: the read-only trio is registered but not active. */
	async function piDefaults() {
		const parts = setup();
		parts.h.active = ["read", "bash", "edit", "write"];
		await parts.h.sessionStart(parts.ctx);
		return parts;
	}

	test("where the shell is gated they stand in for it", async () => {
		const { h, ctx, state } = await piDefaults();
		assert.equal(stateOf(state), "IDLE");
		for (const tool of READ_TOOLS) assert.ok(h.active.includes(tool), `${tool} is active in IDLE`);

		await h.command("", ctx); // S1
		await h.command("", ctx); // S2
		for (const tool of READ_TOOLS) assert.ok(h.active.includes(tool), `${tool} is active in S2`);
		assert.ok(!h.active.includes("bash"), "the shell itself is still gated");
	});

	test("the free shell does not get them as well", async () => {
		const { h, ctx, state } = await piDefaults();
		for (const _ of [0, 1, 2]) await h.command("", ctx); // S3
		await h.advance(ctx); // S4
		assert.equal(stateOf(state), "S4");
		assert.ok(h.active.includes("bash"), "the shell is free here");
		for (const tool of READ_TOOLS) {
			assert.ok(!h.active.includes(tool), `${tool} stays off where bash already covers it`);
		}

		await h.workflow("repair", ctx);
		for (const tool of READ_TOOLS) assert.ok(!h.active.includes(tool), `repair has its own shell`);
	});

	test("a configured read-only tool is kept where the shell is free", async () => {
		const { h, ctx } = setup();
		h.active = ["read", "bash", "edit", "write", "grep"];
		await h.sessionStart(ctx);
		for (const _ of [0, 1, 2]) await h.command("", ctx); // S3
		await h.advance(ctx); // S4
		assert.ok(h.active.includes("grep"), "the human's own grep survives");
	});

	test("they never enter the baseline, so disable restores the configured set", async () => {
		const { h, ctx } = await piDefaults();
		await h.workflow("disable", ctx);
		assert.deepEqual([...h.active].sort(), ["bash", "edit", "read", "write"], "nothing was added to the human's set");
	});
});

describe("the tool baseline", () => {
	/** A fresh plugin instance, as a reload or a restart creates one, with the live set pi restored. */
	function restart(sessionId: string, sessionDir: string, state: SessionState, active: string[]) {
		const h = harness(root);
		h.active = active;
		const ctx = h.ctxFor({
			sessionId,
			sessionDir,
			sessionFile: join(sessionDir, `${sessionId}.jsonl`),
			state,
		});
		return { h, ctx };
	}

	test("a restart with the governed set live still knows the state's tools", async () => {
		const first = setup("session-a");
		await first.h.sessionStart(first.ctx);
		for (const _ of [0, 1, 2]) await first.h.command("", first.ctx); // S3
		await first.h.advance(first.ctx); // S4
		await first.h.advance(first.ctx); // S6
		assert.equal(stateOf(first.state), "S6");
		assert.ok(!first.h.active.includes("edit"), "S6 may not edit");
		assert.ok(!first.h.active.includes("bash"), "S6 has only the gated shell");
		const governed = [...first.h.active];

		// A restart: a fresh plugin instance, and pi restores the set the plugin left behind.
		const second = restart("session-a", first.sessionDir, first.state, governed);
		await second.h.sessionStart(second.ctx);
		assert.equal(stateOf(first.state), "S6", "resumed in the same state");

		// The captured baseline is what makes disable restore the user's tools.
		await second.h.workflow("disable", second.ctx);
		assert.ok(second.h.active.includes("edit"), "edit restored from the baseline");
		assert.ok(second.h.active.includes("bash"), "shell restored from the baseline");

		// Re-enabled, the same baseline serves the next state: S6 → S5 → S4.
		await second.h.workflow("enable", second.ctx);
		assert.ok(!second.h.active.includes("edit"), "governed again in S6");
		await second.h.command("q", second.ctx); // S6 → S5
		await second.h.command("", second.ctx); // S5 → S4
		assert.equal(stateOf(first.state), "S4");
		assert.ok(second.h.active.includes("edit"), "the baseline still names edit");
		assert.ok(second.h.active.includes("bash"), "and the shell");
		assert.ok(!second.h.active.includes(GATED_SHELL_TOOL), "the gated shell is gone in S4");
	});

	test("a configuration without edit or shell never gains them", async () => {
		const { h, ctx, state } = setup();
		const configured = ["read", "grep"];
		h.active = configured;
		await h.sessionStart(ctx);
		for (const _ of [0, 1, 2]) await h.command("", ctx); // S3
		await h.advance(ctx); // S4
		assert.equal(stateOf(state), "S4");
		assert.ok(!h.active.includes("edit"), "no edit: the baseline never had it");
		assert.ok(!h.active.includes("bash"), "no free shell: the baseline never had it");
		assert.ok(h.active.includes(STATE_TOOL), "the plugin's own tool needs no baseline");

		await h.workflow("disable", ctx);
		assert.deepEqual([...h.active].sort(), [...configured].sort(), "disable restores exactly that baseline");
	});

	test("a session first seen while already governed does not enshrine the governed set", async () => {
		const first = setup("session-a");
		// A session from before the baseline existed: pi resumes it with what the plugin left.
		first.h.active = ["read", STATE_TOOL, GATED_SHELL_TOOL];
		await first.h.sessionStart(first.ctx);
		const baseline = () =>
			first.state.entries.find((entry) => (entry as any).customType === "workflow-tools") as any;
		assert.equal(baseline(), undefined, "the degraded set is not persisted");

		// The human restores their tools while the workflow is off, then starts again.
		await first.h.workflow("disable", first.ctx);
		const second = restart("session-a", first.sessionDir, first.state, ["read", "edit", "bash"]);
		await second.h.sessionStart(second.ctx);
		assert.deepEqual(baseline()?.data?.tools, ["read", "edit", "bash"], "the real set is captured now");
	});

	test("a degraded baseline denies editing and the shell outside repair mode", async () => {
		const { h, ctx, state } = setup();
		// First seen while governed, so there is no baseline: the state alone decides.
		h.active = ["read", STATE_TOOL];
		await h.sessionStart(ctx);
		for (const _ of [0, 1, 2]) await h.command("", ctx); // S3
		await h.advance(ctx); // S4, which may always edit and run commands
		assert.equal(stateOf(state), "S4");
		for (const tool of ["edit", "write", "bash"]) {
			assert.ok(!h.active.includes(tool), `${tool} is not in the baseline and S4 may not invent it`);
		}
		assert.ok(!h.active.includes(GATED_SHELL_TOOL), "S4's shell is free, so there is no gated shell either");
	});

	test("repair mode gets editing and the shell even when the baseline lost them", async () => {
		const { h, ctx, state } = setup();
		// The shape of a session that was governed before the baseline existed: no entry,
		// and pi restored the degraded set the plugin itself had left behind.
		h.active = ["read", STATE_TOOL, GATED_SHELL_TOOL];
		await h.sessionStart(ctx);
		assert.ok(!h.active.includes("edit"), "the baseline is degraded");

		await h.workflow("repair", ctx);
		assert.equal(badge(state), "S8 (REPAIR)");
		for (const tool of ["edit", "write", "bash"]) {
			assert.ok(h.active.includes(tool), `${tool} is what repair is for`);
		}
		assert.ok(!h.active.includes(GATED_SHELL_TOOL), "repair's shell is free, not gated");
	});

	test("repair mode's tools are a loan, not a baseline", async () => {
		const first = setup("session-a");
		// First seen while governed: nothing to recover, so the baseline is unknown.
		first.h.active = ["read", STATE_TOOL, GATED_SHELL_TOOL];
		await first.h.sessionStart(first.ctx);
		const baseline = () =>
			first.state.entries.find((entry) => (entry as any).customType === "workflow-tools") as any;

		// Whatever the baseline says, repair work has what it needs.
		await first.h.workflow("repair", first.ctx);
		for (const tool of ["edit", "write", "bash"]) {
			assert.ok(first.h.active.includes(tool), `${tool} is what repair work needs`);
		}

		// The restart repair mode cannot survive, with the lent set still live.
		const second = restart("session-a", first.sessionDir, first.state, [...first.h.active]);
		await second.h.sessionStart(second.ctx);
		assert.equal(badge(first.state), "IDLE", "repair mode is memory-only");
		assert.equal(baseline(), undefined, "the loan is not recorded as the human's set");
		await second.h.workflow("disable", second.ctx);
		assert.ok(!second.h.active.includes("edit"), "the loan did not become the human's tool");
		assert.ok(!second.h.active.includes("bash"), "and it did not become their shell");
	});

	test("repair mode also overrides a recorded baseline that lost them", async () => {
		const { h, ctx, state } = setup();
		// A baseline entry exists but is wrong: this is the "the baseline has issues" case.
		state.entries.push({ type: "custom", customType: "workflow-tools", data: { tools: ["read"] } });
		h.active = ["read", "web_fetch_exa", STATE_TOOL];
		await h.sessionStart(ctx);
		assert.equal(badge(state), "IDLE");
		assert.ok(!h.active.includes("edit"), "the recorded baseline is what governs");
		assert.ok(h.active.includes("web_fetch_exa"), "a tool the plugin does not manage is left alone");

		await h.workflow("repair", ctx);
		for (const tool of ["edit", "write", "bash"]) {
			assert.ok(h.active.includes(tool), `${tool} does not wait for the baseline in repair`);
		}
		assert.ok(h.active.includes("web_fetch_exa"), "and the unrelated tool is still there");
		assert.ok(h.active.includes(STATE_TOOL), "workflow_state, as always");
	});
});

describe("gated shell", () => {
	test("the description discourages the shell and asks last", () => {
		const { h } = setup();
		const description = h.toolDescription(GATED_SHELL_TOOL);
		assert.ok(description, "bash_approved is registered");
		assert.match(description, /read, grep, find or ls/);
		assert.match(description, /then ask/);
		assert.doesNotMatch(description, /later state/, "the deferral rule belongs to the prompt");
	});

	test("denial returns a normal tool result and runs nothing", async () => {
		const { h, ctx, state } = setup();
		await h.sessionStart(ctx);
		await h.command("", ctx); // S1

		const denyCtx = h.ctxFor({
			sessionId: "session-a",
			sessionDir: (ctx as any).sessionManager.getSessionDir(),
			sessionFile: "f",
			state,
			confirmAnswer: false,
		});
		const result = await h.runGated("ls", denyCtx);
		assert.match(result.content[0].text, /Denied/);
		assert.notEqual(result.isError, true, "denial is not an error");
	});

	test("approval runs the command in the local shell and returns its output", async () => {
		const { h, ctx } = setup();
		await h.sessionStart(ctx);
		await h.command("", ctx); // S1
		h.setExecResult({ stdout: "file1\nfile2" });
		const result = await h.runGated("ls", ctx);
		assert.equal(result.content[0].text, "file1\nfile2");
		assert.equal(h.execCalls.length, 1, "runs without going through the bash tool");
		assert.equal(h.execCalls[0]?.command, "bash");
		assert.deepEqual(h.execCalls[0]?.args, ["-c", "ls"]);
		assert.ok(h.execCalls[0]?.cwd, "runs in the project directory");
	});

	test("a failing command is an error result, not a crash", async () => {
		const { h, ctx } = setup();
		await h.sessionStart(ctx);
		await h.command("", ctx); // S1
		h.setExecResult({ stderr: "boom", code: 2 });
		const result = await h.runGated("false", ctx);
		assert.equal(result.isError, true);
		assert.match(result.content[0].text, /boom/);
	});

	test("gated shell is refused where bash is already free", async () => {
		const { h, ctx, state } = setup();
		await h.sessionStart(ctx);
		await resume(h, {
			sessionId: "session-a",
			sessionDir: (ctx as any).sessionManager.getSessionDir(),
			state,
			previous: { S4: "S4" },
		});
		const result = await h.runGated("ls", ctx);
		assert.equal(result.isError, true);
		assert.match(result.content[0].text, /use bash directly/);
	});
});

describe("blocking and repair", () => {
	test("a second session is stopped in S1 and told who holds it", async () => {
		const first = setup("session-a");
		await first.h.sessionStart(first.ctx);
		await first.h.command("", first.ctx);
		await first.h.command("", first.ctx); // A holds S2

		const second = setup("session-b");
		await second.h.sessionStart(second.ctx);
		await second.h.command("", second.ctx); // B → S1
		await second.h.command("", second.ctx); // blocked
		assert.equal(badge(second.state), "S1 (ALIGN)");
		assert.match(second.state.notes.at(-1)?.message ?? "", /Blocked: session session/);
	});

	test("holder in S6 offers the close-and-continue dialog", async () => {
		const first = setup("session-a");
		await first.h.sessionStart(first.ctx);
		for (const _ of [0, 1, 2]) await first.h.command("", first.ctx); // S3
		await first.h.advance(first.ctx);
		await first.h.advance(first.ctx); // S6, holds the iteration record

		const second = setup("session-b");
		const selectCtx = second.h.ctxFor({
			sessionId: "session-b",
			sessionDir: (second.ctx as any).sessionManager.getSessionDir(),
			sessionFile: "b.jsonl",
			state: second.state,
			selectAnswers: ["Close it and continue"],
		});
		await second.h.sessionStart(selectCtx);
		await second.h.command("", selectCtx); // S1
		await second.h.command("", selectCtx); // dialog → close A → S2

		assert.equal(stateOf(second.state), "S2");

		// A wakes up: it was closed backstage, so it lands in IDLE with a warning.
		const resumed = await resume(first.h, {
			sessionId: "session-a",
			sessionDir: first.sessionDir,
			state: first.state,
			previous: { S6: "S6" },
		});
		assert.equal(stateOf(first.state), "IDLE", "closed session returns to IDLE");
		assert.match(
			first.state.notes.map((n) => n.message).join("\n"),
			/closed by another session/,
		);
	});

	test("a conflicting iteration record puts the session in S8 (REPAIR) and rejects commands", async () => {
		const { h, ctx, state, recordPath } = setup("session-a");
		takeIterationRecord(recordPath, "session-b", "/b.jsonl", "S3", 1);
		await resume(h, {
			sessionId: "session-a",
			sessionDir: (ctx as any).sessionManager.getSessionDir(),
			state,
			previous: { S3: "S3" },
		});
		assert.equal(badge(state), "S8 (REPAIR)");
		assert.ok(
			state.notes.some((note) => note.message.includes(recordPath)),
			"the repair notice names the iteration record file",
		);
		assert.ok(h.active.includes("edit"), "S8 may edit (only under workflow/)");
		assert.equal(await h.toolCall("bash", { command: "ls" }, ctx), undefined, "shell is free in repair mode");
		assert.equal(await h.toolCall("edit", { path: "workflow/src/x.ts" }, ctx), undefined, "workflow edits allowed");
		assert.equal((await h.toolCall("edit", { path: "src/x.ts" }, ctx))?.block, true, "edits outside workflow are refused");
		await h.command("", ctx);
		assert.match(state.notes.at(-1)?.message ?? "", /Repair mode/);
	});

	test("a lost iteration record is re-created in S2/S3 and means a lost iteration in S4–S6", async () => {
		const a = setup("session-a");
		await a.h.sessionStart(a.ctx);
		await a.h.command("", a.ctx); // S1
		await a.h.command("", a.ctx); // S2, iteration 1
		rmSync(a.recordPath);

		await a.h.context([{ role: "system", content: "pi's prompt" }], a.ctx);
		// The counter lived in that file too, so the id restarts from the archive (empty).
		assert.equal(readIterationRecord(a.recordPath)?.iterationId, 1, "re-created, matching the plan on disk");
		assert.equal(badge(a.state), "S2 (SPEC)");

		// While implementing, a without an iteration record session cannot be told apart from a quick pass.
		await a.h.command("", a.ctx); // S3
		await a.h.advance(a.ctx); // S4
		rmSync(a.recordPath);
		await a.h.context([{ role: "system", content: "pi's prompt" }], a.ctx);
		assert.equal(readIterationRecord(a.recordPath), null, "nothing is invented");
		assert.match(a.state.notes.at(-1)?.message ?? "", /iteration record of the project scope is gone/);

		const refused = await a.h.advance(a.ctx, { state: "S3" });
		assert.equal(refused.isError, true, "the iteration went with the iteration record");
	});

	test("a lost iteration record in S1 is announced once and the next iteration starts fresh", async () => {
		const a = setup("session-a");
		await a.h.sessionStart(a.ctx);
		await a.h.command("", a.ctx); // S1
		await a.h.command("", a.ctx); // S2, iteration 1
		await a.h.command("", a.ctx); // S3
		await a.h.advance(a.ctx, { state: "S1" }); // the agent pauses its own iteration
		assert.equal(readIterationRecord(a.recordPath)?.state, "S1", "S1 can hold a iteration record");

		rmSync(a.recordPath);
		await a.h.context([{ role: "system", content: "pi's prompt" }], a.ctx);
		assert.equal(readIterationRecord(a.recordPath), null, "S1 does not invent one: it proves nothing");

		const said = () =>
			a.state.notes.filter((note) => /no longer inside an iteration/.test(note.message));
		assert.equal(said().length, 1, "the loss is named");
		assert.match(said()[0]?.message ?? "", /next \/proceed starts a new iteration/);

		await a.h.context([{ role: "system", content: "pi's prompt" }], a.ctx);
		assert.equal(said().length, 1, "said once, not per request");

		await a.h.command("", a.ctx); // S1 → S2
		assert.equal(readIterationRecord(a.recordPath)?.state, "S2", "a new iteration, not the lost one");
	});

	test("repair mode neither invents nor ends an iteration, and nothing leaves it", async () => {
		const a = setup("session-a");
		await a.h.sessionStart(a.ctx);
		await a.h.command("", a.ctx); // S1
		await a.h.command("", a.ctx); // S2, iteration 1
		// Another session takes the record: what repair mode exists for.
		rmSync(a.recordPath);
		takeIterationRecord(a.recordPath, "session-b", "/b.jsonl", "S3", 1);

		await a.h.context([{ role: "system", content: "pi's prompt" }], a.ctx);
		assert.equal(badge(a.state), "S8 (REPAIR)");
		assert.equal(readIterationRecord(a.recordPath)?.sessionId, "session-b", "the evidence is kept");

		// No state command gets out, and nothing starts a turn.
		const turns = a.h.messages.length;
		await a.h.command("", a.ctx);
		assert.match(a.state.notes.at(-1)?.message ?? "", /Repair mode/);
		assert.equal(await a.h.advance(a.ctx).then((r: any) => r.isError), true);
		assert.equal(a.h.messages.length, turns, "no handover turn");
	});

	test("a quick pass after a finished iteration is not mistaken for a lost iteration record", async () => {
		const a = setup("session-a");
		await a.h.sessionStart(a.ctx);
		for (const _ of [0, 1, 2]) await a.h.command("", a.ctx); // S3, iteration 1
		await a.h.advance(a.ctx); // S4
		await a.h.advance(a.ctx); // S6
		const selectorCtx = a.h.ctxFor({
			sessionId: "session-a",
			sessionDir: (a.ctx as any).sessionManager.getSessionDir(),
			sessionFile: (a.ctx as any).sessionManager.getSessionFile(),
			state: a.state,
			selectAnswers: ["Back to idle"],
		});
		await a.h.command("", selectorCtx); // S6 → S7 → selector → IDLE: the iteration is over
		assert.equal(readIterationRecord(a.recordPath), null, "the iteration ended");

		await a.h.command("q", selectorCtx); // IDLE → S5, a quick pass
		await a.h.command("", selectorCtx); // S4
		await a.h.context([{ role: "system", content: "pi's prompt" }], selectorCtx);
		assert.ok(
			!a.state.notes.some((note) => /record of the project scope is gone/.test(note.message)),
			"nothing was lost: the iteration ended",
		);
	});

	test("closing a session that was already gone does not corrupt the iteration record", async () => {
		const { recordPath } = setup("session-a");
		markClosed(recordPath, "session-x");
		assert.equal(takeIterationRecord(recordPath, "session-a", "/a", "S2", 1).ok, true);
	});

	test("a session closed mid-turn drops to IDLE before its next tool call", async () => {
		const a = setup("session-a");
		await a.h.sessionStart(a.ctx);
		for (const _ of [0, 1, 2]) await a.h.command("", a.ctx); // S3
		await a.h.advance(a.ctx); // S4: edit and bash are free
		assert.ok(a.h.active.includes("edit"));

		markClosed(a.recordPath, "session-a");
		assert.equal(takeIterationRecord(a.recordPath, "session-b", "/b.jsonl", "S2", 1).ok, true);

		const result = await a.h.toolCall("edit", { path: join(root, "SPEC.md") }, a.ctx);
		assert.equal(result?.block, true, "the write is refused");
		assert.equal(stateOf(a.state), "IDLE", "not REPAIR");
		assert.match(a.state.notes.at(-1)?.message ?? "", /closed by another session/);
		assert.equal(readIterationRecord(a.recordPath)?.sessionId, "session-b", "the holder keeps the iteration record");
	});

	test("a session closed between turns is corrected before it plans", async () => {
		const a = setup("session-a");
		await a.h.sessionStart(a.ctx);
		for (const _ of [0, 1, 2]) await a.h.command("", a.ctx); // S3
		await a.h.advance(a.ctx);
		await a.h.advance(a.ctx); // S6, waiting for the human

		markClosed(a.recordPath, "session-a");
		assert.equal(takeIterationRecord(a.recordPath, "session-b", "/b.jsonl", "S2", 1).ok, true);

		await a.h.context([{ role: "system", content: "pi's prompt" }], a.ctx);
		assert.equal(badge(a.state), "IDLE");
		assert.ok(
			!a.state.notes.some((note) => /Repair mode/.test(note.message)),
			"the iteration record check never saw a conflict",
		);
	});
});

describe("/workflow", () => {
	test("improve switches to the workflow scope from every state and leaves the project alone", async () => {
		for (const setupState of ["IDLE", "S1", "S2", "S3", "S4", "S5", "S6", "S7"] as const) {
			const { h, ctx, state, recordPath, workflowRecordPath } = setup();
			// One temp root for the whole test: each pass starts from a clean project.
			rmSync(recordPath, { force: true });
			rmSync(workflowRecordPath, { force: true });
			rmSync(join(root, "PLAN.md"), { force: true });
			rmSync(join(root, "archive"), { recursive: true, force: true });
			await h.sessionStart(ctx);
			// Walk to the requested state the honest way, where possible.
			if (setupState !== "IDLE") {
				await resume(h, {
					sessionId: "session-a",
					sessionDir: (ctx as any).sessionManager.getSessionDir(),
					state,
					previous: { [setupState]: setupState },
				});
			}
			const before = readIterationRecord(recordPath);
			const sent = h.messages.length;
			await h.workflow("improve", ctx);
			// The workflow scope is `IDLE` in every one of these: the switch leaves it there
			// and writes nothing, whatever the project scope was doing.
			assert.equal(badge(state), "IDLE (WORKFLOW)", `from ${setupState}`);
			assert.equal(h.messages.length, sent, `no turn from ${setupState}`);
			assert.equal(readIterationRecord(workflowRecordPath), null, `no workflow iteration from ${setupState}`);
			const after = readIterationRecord(recordPath);
			assert.equal(after?.iterationId ?? null, before?.iterationId ?? null, `iteration from ${setupState}`);
			assert.equal(after?.state ?? null, before?.state ?? null, `state recorded from ${setupState}`);

			// Back: a return, not a start — the project scope resumes exactly where it was,
			// `IDLE` included.
			await h.workflow("project", ctx);
			assert.equal(stateOf(state), setupState, `back to ${setupState}`);
		}
	});

	test("a return to the project scope starts nothing", async () => {
		const { h, ctx, state } = setup();
		await h.sessionStart(ctx);
		assert.equal(badge(state), "IDLE");

		// Improving takes you to the workflow scope and leaves it `IDLE`: the human speaks
		// next, so nothing is handed to the agent and nothing is written.
		await h.workflow("improve", ctx);
		assert.equal(badge(state), "IDLE (WORKFLOW)");
		assert.equal(h.messages.length, 0, "an idle workflow scope writes nothing");
		assert.match(state.notes.at(-1)?.message ?? "", /Switched from the project scope to the workflow scope: IDLE \(WORKFLOW\)/);

		// Returning is not different: `IDLE` stays `IDLE`, and nothing is handed over.
		await h.workflow("project", ctx);
		assert.equal(stateOf(state), "IDLE", "the return left the project scope idle");
		assert.equal(badge(state), "IDLE", "and the badge says so");
		assert.equal(h.messages.length, 0, "a return sends no line");
	});

	test("improve aborts a running turn and starts none", async () => {
		const { h, ctx, state } = setup();
		await h.sessionStart(ctx);
		state.idle = false;
		await h.workflow("improve", ctx);
		assert.equal(state.aborts, 1);
		assert.equal(badge(state), "IDLE (WORKFLOW)");
		assert.equal(h.messages.length, 0, "nothing is written, so nothing has to settle first");
		assert.equal(state.idleWaits, 0);
		assert.match(state.notes.at(-1)?.message ?? "", /IDLE \(WORKFLOW\)/);
	});

	test("improve into a paused state writes one line and starts no turn", async () => {
		const { h, ctx, state } = setup();
		await h.sessionStart(ctx);
		for (const _ of [0, 1, 2]) await h.command("", ctx); // project S3
		await h.workflow("improve", ctx); // workflow IDLE
		await h.command("", ctx); // workflow S1
		await h.command("", ctx); // workflow S2, an iteration
		await h.command("", ctx); // workflow S3
		await h.workflow("project", ctx);

		const before = h.messages.length;
		await h.workflow("improve", ctx);
		assert.equal(badge(state), "S3 (PLAN · WORKFLOW)", "the paused state is resumed, not started over");
		assert.equal(h.messages.length, before + 1, "one line, no turn");
		assert.match(h.messages.at(-1)?.content ?? "", /Switched to the workflow scope, still in S3 \(PLAN · WORKFLOW\)/);
		assert.match(h.messages.at(-1)?.content ?? "", /on disk is unchanged/);
		assert.equal(h.messages.at(-1)?.options?.triggerTurn, false);
	});

	test("improve in the workflow scope is a noop with a warning", async () => {
		const { h, ctx, state } = setup();
		await h.sessionStart(ctx);
		await h.workflow("improve", ctx);
		assert.equal(h.messages.length, 0);
		await h.workflow("improve", ctx);
		assert.equal(h.messages.length, 0, "no second line, no turn");
		assert.match(state.notes.at(-1)?.message ?? "", /Already in the workflow scope/);
	});

	test("disable restores tools, clears the label, resets to IDLE and keeps the iteration record", async () => {
		const { h, ctx, state, recordPath } = setup();
		await h.sessionStart(ctx);
		await h.command("", ctx);
		await h.command("", ctx); // S2, holds the iteration record

		await h.workflow("disable", ctx);
		assert.equal(badge(state), undefined, "badge removed on disable");
		assert.ok(h.active.includes("bash"), "shell restored");
		assert.ok(h.active.includes("edit"), "edit restored");
		assert.ok(!h.active.includes(GATED_SHELL_TOOL), "gated shell removed");
		assert.equal(
			takeIterationRecord(recordPath, "another-session", "/x", "S2", 1).ok,
			false,
			"the iteration is frozen, not freed",
		);
		assert.equal(readIterationRecord(recordPath)?.sessionId, "session-a");
		assert.equal(lastStateOf(state), "S2", "disabling writes no state record");

		// Disabled means the workflow does not govern: no transition, no prompt section, no blocks.
		await h.input("hello", ctx);
		assert.equal(badge(state), undefined);
		assert.equal(await h.toolCall("edit", { path: "anything.ts" }, ctx), undefined);
		await h.command("", ctx);
		assert.match(state.notes.at(-1)?.message ?? "", /disabled/);
	});

	test("disable leaves the record alone, so enable returns to the same state", async () => {
		const { h, ctx, state, recordPath } = setup();
		await h.sessionStart(ctx);
		await h.command("q", ctx); // S5, a quick pass with no iteration record
		await h.workflow("disable", ctx);
		assert.equal(lastStateOf(state), "S5", "nothing was written");
		await h.workflow("enable", ctx);
		assert.equal(stateOf(state), "S5", "back in the quick pass, not in IDLE");
		assert.equal(readIterationRecord(recordPath), null, "and still without a iteration record");
	});

	test("enable returns to IDLE and governs again", async () => {
		const { h, ctx, state } = setup();
		await h.sessionStart(ctx);
		await h.workflow("disable", ctx);
		await h.workflow("enable", ctx);
		assert.equal(stateOf(state), "IDLE");
		assert.ok(!h.active.includes("bash"), "IDLE has the gated shell again");
		await h.command("", ctx);
		assert.equal(stateOf(state), "S1");
	});

	test("bare /workflow reports state, iteration record and enabled flag", async () => {
		const { h, ctx, state } = setup();
		await h.sessionStart(ctx);
		await h.command("", ctx);
		await h.command("", ctx); // S2
		await h.workflow("", ctx);
		assert.match(state.notes.at(-1)?.message ?? "", /→ project: S2 \(SPEC\)/);
		assert.match(state.notes.at(-1)?.message ?? "", /record: held here in S2 \(iteration 1\)/);
		assert.match(state.notes.at(-1)?.message ?? "", /workflow: IDLE \(WORKFLOW\)/);

		await h.workflow("disable", ctx);
		await h.workflow("", ctx);
		assert.match(state.notes.at(-1)?.message ?? "", /disabled/);
	});

	test("unknown /workflow arguments error", async () => {
		const { h, ctx, state } = setup();
		await h.sessionStart(ctx);
		await h.workflow("bogus", ctx);
		assert.match(state.notes.at(-1)?.message ?? "", /Unknown \/workflow argument/);
	});

	test("/workflow repair is offered as a completion and named in the error", async () => {
		const { h, ctx, state } = setup();
		await h.sessionStart(ctx);
		const command = h.commands.get("workflow") as any;
		assert.deepEqual(
			command.getArgumentCompletions("rep").map((c: any) => c.value),
			["repair"],
		);
		await h.workflow("bogus", ctx);
		assert.match(state.notes.at(-1)?.message ?? "", /\/workflow repair/);
	});

	test("/workflow repair enters repair mode from IDLE and restricts edits", async () => {
		const { h, ctx, state } = setup();
		await h.sessionStart(ctx);
		await h.workflow("repair", ctx);

		assert.equal(badge(state), "S8 (REPAIR)");
		assert.match(state.notes.at(-1)?.message ?? "", /repair mode/i);
		assert.equal(await h.toolCall("bash", { command: "ls" }, ctx), undefined, "the shell is free");
		assert.equal(await h.toolCall("edit", { path: "workflow/src/x.ts" }, ctx), undefined, "the plugin is editable");
		assert.equal((await h.toolCall("edit", { path: "src/x.ts" }, ctx))?.block, true, "the project is not");

		await h.command("", ctx);
		assert.match(state.notes.at(-1)?.message ?? "", /Repair mode/);
	});

	test("/workflow repair enters repair mode from S6 without writing a record", async () => {
		const { h, ctx, state, recordPath } = setup();
		await h.sessionStart(ctx);
		for (const _ of [0, 1, 2]) await h.command("", ctx); // S3, iteration 1
		await h.advance(ctx); // S4
		await h.advance(ctx); // S6
		const before = readIterationRecord(recordPath);
		assert.equal(before?.state, "S6");

		await h.workflow("repair", ctx);
		assert.equal(badge(state), "S8 (REPAIR)");
		assert.equal(lastStateOf(state), "S6", "the recorded state is untouched");
		assert.deepEqual(readIterationRecord(recordPath), before, "the iteration record is untouched");
	});

	test("repair refuses while the workflow is disabled", async () => {
		const { h, ctx, state } = setup();
		await h.sessionStart(ctx);
		await h.workflow("disable", ctx);
		await h.workflow("repair", ctx);
		assert.match(state.notes.at(-1)?.message ?? "", /disabled here/);
		assert.equal(badge(state), undefined);
	});

	test("improve refuses while disabled", async () => {
		const { h, ctx, state } = setup();
		await h.sessionStart(ctx);
		await h.workflow("disable", ctx);
		await h.workflow("improve", ctx);
		assert.match(state.notes.at(-1)?.message ?? "", /disabled here/);
	});
});

function sectionFor(
	state: "S1" | "S2" | "S3",
	extra: { blockedBy?: { state: string; sessionId: string } | null; repair?: boolean } = {},
): string {
	return statePrompt(state, {
		blockedBy: (extra.blockedBy ?? null) as never,
		repair: extra.repair ?? false,
		scope: "project",
		scopeRoot: root,
		specsDir: `${root}/specs/`,
		planFile: `${root}/PLAN.md`,
		workflowDir: `${root}/workflow/`,
		otherScope: { scope: "workflow", state: "IDLE", iteration: null },
		iteration: null,
	});
}

describe("state section", () => {
	test("an unchanged state adds nothing to the request", async () => {
		const { h, ctx } = setup();
		await h.sessionStart(ctx);
		await h.command("", ctx); // S1
		const messages = [
			{ role: "system", content: "prompt", sections: { workflow: sectionFor("S1") }, timestamp: 0 },
			{ role: "user", content: "hello", timestamp: 1 },
		];
		assert.equal(await h.context(messages, ctx), undefined);
		void statePrompt;
	});

	test("every model request is traced next to the iteration record file", async () => {
		const { h, ctx, sessionDir } = setup();
		await h.sessionStart(ctx);
		await h.command("", ctx); // S1
		const messages = [
			{ role: "system", content: "prompt", sections: { workflow: sectionFor("S1") }, timestamp: 0 },
			{ role: "user", content: "hello", timestamp: 1 },
		];
		await h.context(messages, ctx);
		await h.command("", ctx); // S2, so the section differs from the transcript
		await h.context(messages, ctx);

		const lines = readFileSync(tracePathFor(sessionDir), "utf8")
			.trim()
			.split("\n")
			.map((line) => JSON.parse(line));
		assert.equal(lines.length, 2, "one line per request");
		assert.deepEqual(
			lines.map((line) => [line.state, line.patched, line.messages]),
			[
				["S1", false, 2],
				["S2", true, 2],
			],
		);
		assert.match(lines[0].section, /^[0-9a-f]{12}$/);
		assert.notEqual(lines[0].section, lines[1].section, "the section text differs per state");
		assert.ok(lines[0].tools.includes(STATE_TOOL), "the tools we asked for are recorded");
	});

	test("a state change inside the run is re-asserted once", async () => {
		const { h, ctx } = setup();
		await h.sessionStart(ctx);
		await h.command("", ctx); // S1
		await h.command("", ctx); // S2
		const messages = [
			{ role: "system", content: "prompt", sections: { workflow: sectionFor("S1") }, timestamp: 0 },
			{ role: "user", content: "go", timestamp: 1 },
			{ role: "system", content: "", toolsAdded: [{ name: "edit" }], timestamp: 2 },
		];
		const result = await h.context(messages, ctx);
		assert.ok(result, "the patch is added");
		const carried = result.messages.filter((m: any) => typeof m.sections?.workflow === "string");
		assert.equal(carried.length, 2, "the leading section plus one patch");
		assert.match(carried.at(-1)?.sections.workflow ?? "", /Workflow state: S2/);
		assert.equal(result.messages[0]?.sections.workflow, sectionFor("S1"), "leading message untouched");
		assert.ok(result.messages.some((m: any) => Array.isArray(m.toolsAdded)), "tool patch kept");
		assert.equal(await h.context(result.messages, ctx), undefined, "idempotent");
	});

	test("a stale patch is replaced, not accumulated", async () => {
		const { h, ctx } = setup();
		await h.sessionStart(ctx);
		await h.command("", ctx); // S1
		await h.command("", ctx); // S2
		await h.command("", ctx); // S3
		const messages = [
			{ role: "system", content: "prompt", sections: { workflow: sectionFor("S1") }, timestamp: 0 },
			{ role: "system", content: "", sections: { workflow: sectionFor("S2") }, timestamp: 1 },
		];
		const result = await h.context(messages, ctx);
		const carried = result.messages.filter((m: any) => typeof m.sections?.workflow === "string");
		assert.equal(carried.length, 2, "one leading section, one patch");
		assert.match(carried.at(-1)?.sections.workflow ?? "", /Workflow state: S3/);
	});

	test("leaves pi's own multi-section patches alone", async () => {
		const { h, ctx } = setup();
		await h.sessionStart(ctx);
		await h.command("", ctx); // S1
		await h.command("", ctx); // S2
		const messages = [
			{ role: "system", content: "prompt", sections: { workflow: sectionFor("S1") }, timestamp: 0 },
			{ role: "system", content: "", sections: { workflow: sectionFor("S1"), other: "keep me" }, timestamp: 1 },
		];
		const result = await h.context(messages, ctx);
		assert.ok(result);
		assert.ok(
			result.messages.some((m: any) => m.sections?.other === "keep me"),
			"a foreign section survives",
		);
		assert.match(
			result.messages.at(-1)?.sections?.workflow ?? "",
			/Workflow state: S2/,
			"the workflow section is the current one",
		);
	});

	test("never invents a leading message", async () => {
		const { h, ctx } = setup();
		await h.sessionStart(ctx);
		await h.command("", ctx); // S1
		assert.equal(await h.context([], ctx), undefined);
	});

	test("a disabled workflow adds nothing", async () => {
		const { h, ctx } = setup();
		await h.sessionStart(ctx);
		await h.workflow("disable", ctx);
		assert.equal(await h.context([{ role: "system", content: "prompt" }], ctx), undefined);
	});
});

describe("workflow_state", () => {
	test("reports the live state, permissions and iteration record", async () => {
		const { h, ctx } = setup();
		await h.sessionStart(ctx);
		await h.command("", ctx); // S1
		const s1 = await h.workflowState(ctx);
		assert.match(s1.content[0].text, /\[workflow\] S1 \(ALIGN\)/);
		assert.match(s1.content[0].text, /record: free/);
		assert.match(s1.content[0].text, /Must not:/);
		// Both scopes are reported, and which one is current.
		assert.match(s1.content[0].text, /project \(current\): S1/);
		assert.match(s1.content[0].text, /workflow: IDLE/);

		await h.command("", ctx); // S2
		const s2 = await h.workflowState(ctx);
		assert.match(s2.content[0].text, /S2 \(SPEC\)/);
		assert.match(s2.content[0].text, /held by this session in S2 \(iteration 1\)/);
		assert.match(s2.content[0].text, /directly under .*specs/);
		assert.match(s2.content[0].text, /Workflow state: S2 · iteration 1/);
	});

	test("stays active in every state, and reports being disabled", async () => {
		const { h, ctx } = setup();
		await h.sessionStart(ctx);
		for (const _ of [0, 1, 2]) {
			await h.command("", ctx);
			assert.ok(h.active.includes(STATE_TOOL), "state tool active");
		}
		await h.workflow("disable", ctx);
		assert.ok(!h.active.includes(STATE_TOOL), "state tool removed when disabled");
		const disabled = await h.workflowState(ctx);
		assert.match(disabled.content[0].text, /disabled in this session/);
	});
});

describe("a running turn", () => {
	test("refuses a state change underneath it", async () => {
		const { h, ctx, state } = setup();
		await h.sessionStart(ctx);
		await h.command("", ctx); // S1
		state.idle = false;
		await h.command("", ctx); // refused
		assert.equal(stateOf(state), "S1");
		assert.match(state.notes.at(-1)?.message ?? "", /mid-turn/);
	});

	test("/proceed q is refused as well", async () => {
		const { h, ctx, state } = setup();
		await h.sessionStart(ctx);
		state.idle = false;
		await h.command("q", ctx);
		assert.equal(stateOf(state), "IDLE");
	});

	test("/proceed n still starts over and stops the run", async () => {
		const { h, ctx, state } = setup();
		await h.sessionStart(ctx);
		await h.command("q", ctx); // S5
		state.idle = false;
		await h.command("n", ctx);
		assert.equal(stateOf(state), "S1");
		assert.equal(state.aborts, 1);
	});
});

describe("switching", () => {
	test("/proceed s errors when nothing is unfinished", async () => {
		const { h, ctx, state } = setup();
		await h.sessionStart(ctx);
		await h.command("s", ctx);
		assert.match(state.notes.at(-1)?.message ?? "", /nothing is unfinished/);
	});

	test("/proceed s is a warning noop for the holder", async () => {
		const { h, ctx, state } = setup();
		await h.sessionStart(ctx);
		await h.command("", ctx);
		await h.command("", ctx); // S2, we hold it
		await h.command("s", ctx);
		assert.match(state.notes.at(-1)?.message ?? "", /already holds the project scope/);
		assert.equal(state.switches.length, 0);
	});

	test("/proceed s switches a blocked session to the holder", async () => {
		const first = setup("session-a");
		await first.h.sessionStart(first.ctx);
		await first.h.command("", first.ctx);
		await first.h.command("", first.ctx); // A holds S2

		const second = setup("session-b");
		await second.h.sessionStart(second.ctx);
		await second.h.command("", second.ctx); // S1
		await second.h.command("s", second.ctx);
		assert.equal(second.state.switches.length, 1);
		assert.equal(second.state.switches[0], join(second.sessionDir, "session-a.jsonl"));
		// The switch cannot touch that session's state, so the intent is left in the
		// scope's record file and consumed when it opens next.
		assert.equal(consumeFocus(second.recordPath, "session-a"), true);
	});
});

describe("iterations", () => {
	const planText = () => readFileSync(join(root, "PLAN.md"), "utf8");
	const archivedAt = (id: number) => join(root, "archive", `PLAN-${id}.md`);
	const walkToS3 = async (h: ReturnType<typeof harness>, ctx: any) => {
		await h.sessionStart(ctx);
		await h.command("", ctx); // S1
		await h.command("", ctx); // S2, iteration 1
		await h.command("", ctx); // S3
	};

	test("entering S2 starts iteration 1 and writes the template", async () => {
		const { h, ctx, recordPath } = setup();
		await h.sessionStart(ctx);
		await h.command("", ctx); // S1: no iteration yet
		assert.equal(existsSync(join(root, "PLAN.md")), false);
		assert.equal(readIterationRecord(recordPath), null);

		await h.command("", ctx); // S2
		assert.equal(planText(), `# Plan — iteration 1\n\n${TEMPLATE_BODY}`);
		assert.equal(readIterationRecord(recordPath)?.iterationId, 1);
	});

	test("a rework round trip neither archives nor bumps", async () => {
		const { h, ctx, recordPath } = setup();
		await walkToS3(h, ctx);
		writeFileSync(join(root, "PLAN.md"), "# Plan — iteration 1\n\nreal plan\n", "utf8");

		await h.advance(ctx, { state: "S1" }); // the agent takes the work back
		assert.equal(readIterationRecord(recordPath)?.iterationId, 1, "the iteration stays open");
		await h.command("", ctx); // S1 → S2 again
		assert.equal(readIterationRecord(recordPath)?.iterationId, 1, "same iteration");
		assert.equal(planText(), "# Plan — iteration 1\n\nreal plan\n", "the plan is untouched");
		assert.equal(existsSync(join(root, "archive")), false);
	});

	test("/proceed n marks the plan aborted and the next iteration archives it", async () => {
		const { h, ctx, state, recordPath } = setup();
		await walkToS3(h, ctx);
		writeFileSync(join(root, "PLAN.md"), "# Plan — iteration 1\n\nhalf a plan\n", "utf8");

		await h.command("n", ctx); // abort → S1
		assert.equal(stateOf(state), "S1");
		assert.match(planText(), /> aborted \d{4}-\d{2}-\d{2}/);
		assert.equal(readIterationRecord(recordPath), null, "aborting ends the iteration");
		assert.match(state.notes.at(-1)?.message ?? "", /note what is not implemented yet/);

		await h.command("", ctx); // S1 → S2: iteration 2
		assert.equal(readIterationRecord(recordPath)?.iterationId, 2);
		assert.match(readFileSync(archivedAt(1), "utf8"), /> aborted/);
		assert.match(readFileSync(archivedAt(1), "utf8"), /half a plan/);
		assert.equal(planText(), `# Plan — iteration 2\n\n${TEMPLATE_BODY}`);
	});

	test("S7 marks the plan completed and ends the iteration", async () => {
		const { h, ctx, recordPath } = setup();
		await walkToS3(h, ctx);
		writeFileSync(join(root, "PLAN.md"), "# Plan — iteration 1\n\ndone\n", "utf8");

		await h.advance(ctx); // S4
		await h.advance(ctx); // S6
		await h.command("", ctx); // S7
		assert.match(planText(), /> completed \d{4}-\d{2}-\d{2}/);
		assert.equal(readIterationRecord(recordPath), null);
	});

	test("S1 refuses to abandon when it holds no iteration", async () => {
		const { h, ctx, state } = setup();
		await h.sessionStart(ctx);
		await h.command("", ctx); // S1
		await h.command("n", ctx);
		assert.match(state.notes.at(-1)?.message ?? "", /holds no iteration/);
		assert.equal(stateOf(state), "S1");
	});

	test("a quick pass cannot go back to planning", async () => {
		const { h, ctx, state } = setup();
		await h.sessionStart(ctx);
		await h.command("q", ctx); // S5
		await h.command("", ctx); // S4, quick pass

		const result = await h.advance(ctx, { state: "S3" });
		assert.equal(result.isError, true);
		assert.match(result.content[0].text, /holds no iteration/);
		assert.equal(stateOf(state), "S4");
	});

	test("an archive collision enters repair and overwrites nothing", async () => {
		const { h, ctx, state } = setup();
		await walkToS3(h, ctx);
		writeFileSync(join(root, "PLAN.md"), "# Plan — iteration 1\n\nplan\n", "utf8");
		await h.command("n", ctx); // S1, iteration record released

		mkdirSync(join(root, "archive"), { recursive: true });
		writeFileSync(archivedAt(1), "hand written", "utf8");

		await h.command("", ctx); // S2 → collision → repair
		assert.equal(stateOf(state), "S8", "repair mode");
		assert.match(state.notes.at(-1)?.message ?? "", /already there/);
		assert.equal(readFileSync(archivedAt(1), "utf8"), "hand written");
	});

	test("a holder in another session is named at startup", async () => {
		const a = setup("session-a");
		await a.h.sessionStart(a.ctx);
		await a.h.command("", a.ctx);
		await a.h.command("", a.ctx); // iteration 1, S2

		const b = setup("session-b");
		await b.h.sessionStart(b.ctx);
		const notes = b.state.notes.map((note) => note.message).join("\n");
		assert.match(notes, /Iteration 1 is open in the project scope in session session-/);
		assert.match(notes, /\/proceed s switches to it/);
	});

	test("enable and a reload both resume the iteration from the iteration record", async () => {
		const { h, ctx, state, sessionDir } = setup();
		await h.sessionStart(ctx);
		await h.command("", ctx);
		await h.command("", ctx); // S2, iteration 1

		await h.workflow("disable", ctx);
		assert.equal(stateOf(state), undefined, "disabled");
		await h.workflow("enable", ctx);
		assert.equal(stateOf(state), "S2", "back in the iteration");
		assert.match(state.notes.at(-1)?.message ?? "", /iteration 1/);

		// A reload that persisted IDLE still resumes from the iteration record.
		await resume(h, {
			sessionId: "session-a",
			sessionDir,
			state,
			previous: { IDLE: "IDLE" },
		});
		assert.equal(stateOf(state), "S2");
	});
});

describe("spike scratch", () => {
	const scratch = () => join(root, "spike-scratch");
	const seed = () => {
		mkdirSync(scratch(), { recursive: true });
		writeFileSync(join(scratch(), ".gitignore"), "*\n!/.gitignore\n", "utf8");
		writeFileSync(join(scratch(), "probe.js"), "1\n", "utf8");
	};
	const walkToS6 = async (h: ReturnType<typeof harness>, ctx: any) => {
		await h.sessionStart(ctx);
		await h.command("", ctx); // S1
		await h.command("", ctx); // S2, iteration 1
		await h.command("", ctx); // S3
		await h.advance(ctx); // S4
		await h.advance(ctx); // S6
	};

	test("completing the iteration at S7 removes it", async () => {
		const { h, ctx, state } = setup();
		await walkToS6(h, ctx);
		seed();
		await h.command("", ctx); // S6 → S7
		assert.equal(stateOf(state), "S7");
		assert.equal(existsSync(scratch()), false, "the workbench does not survive the iteration");
	});

	test("aborting with /proceed n removes it", async () => {
		const { h, ctx, state } = setup();
		await walkToS6(h, ctx);
		seed();
		await h.command("n", ctx); // abort → S1
		assert.equal(stateOf(state), "S1");
		assert.equal(existsSync(scratch()), false);
	});

	test("a scope switch keeps it for the paused iteration", async () => {
		const { h, ctx } = setup();
		await h.sessionStart(ctx);
		seed();
		await h.workflow("improve", ctx);
		assert.equal(existsSync(scratch()), true, "the paused iteration finds its workbench on resume");
	});

	test("a missing folder is not an error", async () => {
		const { h, ctx, state } = setup();
		await walkToS6(h, ctx);
		assert.equal(existsSync(scratch()), false);
		await h.command("", ctx); // S6 → S7
		assert.equal(stateOf(state), "S7", "cleanup never blocks the ending");
	});

	test("cleanup touches only the root it is given", () => {
		const other = mkdtempSync(join(tmpdir(), "wf-scratch-"));
		try {
			mkdirSync(join(other, "spike-scratch", "deep"), { recursive: true });
			writeFileSync(join(other, "spike-scratch", "deep", "probe.js"), "1\n", "utf8");
			mkdirSync(join(other, "keep", "spike-scratch"), { recursive: true });
			clearScratch(other);
			assert.equal(existsSync(join(other, "spike-scratch")), false);
			assert.equal(
				existsSync(join(other, "keep", "spike-scratch")),
				true,
				"a nested folder is not a scope root",
			);
			clearScratch(join(other, "nowhere")); // a missing root must not throw
		} finally {
			rmSync(other, { recursive: true, force: true });
		}
	});
});

describe("the two scopes", () => {
	test("each scope starts and ends its own iteration", async () => {
		const { h, ctx, workflowRecordPath, recordPath } = setup();
		await h.sessionStart(ctx);
		await h.command("", ctx); // project S1
		await h.command("", ctx); // project S2, iteration 1

		await h.workflow("improve", ctx); // workflow IDLE
		await h.command("", ctx); // workflow S1
		await h.command("", ctx); // workflow S2, iteration 1 of its own

		assert.equal(readIterationRecord(recordPath)?.iterationId, 1);
		assert.equal(readIterationRecord(workflowRecordPath)?.iterationId, 1);
		assert.equal(readIterationRecord(recordPath)?.state, "S2");
		assert.equal(readIterationRecord(workflowRecordPath)?.state, "S2");
		assert.ok(existsSync(join(root, "PLAN.md")), "the project plan");
		assert.ok(existsSync(join(root, "workflow", "PLAN.md")), "the workflow plan");
		assert.notEqual(recordPath, workflowRecordPath);

		// Abandoning the workflow pass releases only the workflow record.
		await h.command("n", ctx); // workflow → S1
		assert.equal(readIterationRecord(workflowRecordPath), null);
		assert.equal(readIterationRecord(recordPath)?.iterationId, 1, "the project iteration is untouched");
	});

	test("the boundary is the scope's root", async () => {
		const { h, ctx } = setup();
		await h.sessionStart(ctx);
		for (const _ of [0, 1, 2]) await h.command("", ctx); // S3
		await h.advance(ctx); // project S4
		assert.equal(await h.toolCall("edit", { path: "src/a.ts" }, ctx), undefined, "project files");
		assert.equal(
			(await h.toolCall("edit", { path: "workflow/src/x.ts" }, ctx))?.block,
			true,
			"the project scope may not edit the plugin",
		);

		await h.workflow("improve", ctx); // workflow IDLE, free of the project's S4
		await h.command("", ctx); // workflow S1
		await h.command("", ctx); // workflow S2
		assert.equal(await h.toolCall("edit", { path: "workflow/specs/s.md" }, ctx), undefined);
		assert.equal((await h.toolCall("edit", { path: "specs/s.md" }, ctx))?.block, true);

		await h.command("", ctx); // workflow S3
		assert.equal(await h.toolCall("edit", { path: "workflow/PLAN.md" }, ctx), undefined);
		assert.equal((await h.toolCall("edit", { path: "PLAN.md" }, ctx))?.block, true);

		await h.advance(ctx); // workflow S4
		assert.equal(await h.toolCall("edit", { path: "workflow/src/x.ts" }, ctx), undefined);
		assert.equal(
			(await h.toolCall("edit", { path: "src/a.ts" }, ctx))?.block,
			true,
			"the workflow scope may not edit the project",
		);
	});

	test("a scope can be worked on while the other one is blocked", async () => {
		const first = setup("session-a");
		await first.h.sessionStart(first.ctx);
		await first.h.command("", first.ctx);
		await first.h.command("", first.ctx); // A holds the project iteration in S2

		const second = setup("session-b");
		await second.h.sessionStart(second.ctx);
		await second.h.command("", second.ctx); // B is blocked in project S1
		assert.equal(badge(second.state), "S1 (ALIGN)");

		await second.h.workflow("improve", second.ctx); // workflow IDLE: free
		await second.h.command("", second.ctx); // workflow S1
		await second.h.command("", second.ctx); // workflow S2: starts its own iteration
		assert.equal(
			readIterationRecord(second.workflowRecordPath)?.sessionId,
			"session-b",
			"the workflow scope is not blocked by the project iteration",
		);
	});

	test("a focus mark brings the session back into the scope it was asked for", async () => {
		const a = setup("session-a");
		await a.h.sessionStart(a.ctx);
		await a.h.workflow("improve", a.ctx); // in the workflow scope, still idle
		assert.equal(badge(a.state), "IDLE (WORKFLOW)");

		markFocus(a.recordPath, "session-a");
		a.state.notes.length = 0;
		await a.h.sessionStart(a.ctx); // a restart
		assert.equal(badge(a.state), "IDLE", "the project scope, and its own state");
		assert.match(a.state.notes.map((n) => n.message).join("\n"), /now in the project scope/);
	});

	test("both scopes and the current one survive a restart", async () => {
		const a = setup("session-a");
		await a.h.sessionStart(a.ctx);
		await a.h.command("", a.ctx); // project S1
		await a.h.workflow("improve", a.ctx); // workflow IDLE
		await a.h.command("", a.ctx); // workflow S1
		await a.h.sessionStart(a.ctx); // restart

		assert.equal(badge(a.state), "S1 (ALIGN · WORKFLOW)", "still in the workflow scope");
		await a.h.workflow("project", a.ctx);
		assert.equal(badge(a.state), "S1 (ALIGN)", "and the project scope kept its own state");

		// Disabling and re-enabling returns to the same scope and the same state.
		await a.h.workflow("improve", a.ctx);
		await a.h.workflow("disable", a.ctx);
		await a.h.workflow("enable", a.ctx);
		assert.equal(badge(a.state), "S1 (ALIGN · WORKFLOW)");
	});

	test("the request trace names the scope", async () => {
		const { h, ctx, sessionDir } = setup();
		await h.sessionStart(ctx);
		await h.workflow("improve", ctx);
		await h.command("", ctx); // workflow S1
		await h.context([{ role: "system", content: "prompt" }], ctx);

		const lines = readFileSync(tracePathFor(sessionDir), "utf8").trim().split("\n");
		const line = JSON.parse(lines.at(-1)!);
		assert.equal(line.scope, "workflow");
		assert.equal(line.state, "S1");
	});

	test("repair mode refuses both switches", async () => {
		const { h, ctx, state, recordPath, sessionDir } = setup();
		takeIterationRecord(recordPath, "session-b", "/b.jsonl", "S3", 1);
		await resume(h, { sessionId: "session-a", sessionDir, state, previous: { S3: "S3" } });
		assert.equal(badge(state), "S8 (REPAIR)");
		await h.workflow("improve", ctx);
		assert.match(state.notes.at(-1)?.message ?? "", /Repair mode/);
		await h.workflow("project", ctx);
		assert.match(state.notes.at(-1)?.message ?? "", /Repair mode/);
	});
});
