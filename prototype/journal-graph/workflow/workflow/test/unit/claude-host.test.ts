/** The helper process of the Claude mod: every question on a real folder, without Claude Code. */

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterEach, beforeEach } from "node:test";
import { workflowDir } from "../../src/artifacts/paths.ts";
import { readStored } from "../../src/artifacts/stored-iteration.ts";
import { answer, CLAUDE_HOST } from "../../src/claude/host.ts";
import type { Memory, Question, Reply, ToolCall, Verdict } from "../../src/claude/mod/hooks/protocol.ts";
import { WORDS } from "../../src/claude/mod/hooks/words.ts";
import { sessionFile } from "../../src/claude/session-file.ts";
import { Harness } from "../../src/harness/harness.ts";
import { newMemory } from "../../src/harness/memory.ts";
import { newSession } from "../../src/harness/session.ts";
import { CLAUDE_TEXT } from "../../src/harness/spec-text.generated.ts";
import { TRIGGERS, WORKFLOW } from "../../src/harness/triggers.ts";
import { PI_HOST } from "../../src/pi/host.ts";
import { STATES, type State } from "../../src/workflow/states.ts";
import { PLUGIN_ROOT, Project } from "../support/project.ts";
import { covers, plainTest, prompts, specTest } from "../support/spec-test.ts";

const STORE_DIR = "WORKFLOW_DIR";
const configured = process.env[STORE_DIR];

let project: Project;
beforeEach(() => {
	project = new Project();
	process.env[STORE_DIR] = project.storeDir;
});
afterEach(() => {
	project.remove();
	if (configured === undefined) delete process.env[STORE_DIR];
	else process.env[STORE_DIR] = configured;
});

/** One Claude session as the mod keeps it: a memory, and a question at a time. */
class Session {
	readonly id: string;
	memory: Memory = { off: false, repair: null, arrival: null };
	turnRuns = false;
	backgroundWork = false;
	lastRow: string | null = null;

	constructor(id = "me") {
		this.id = id;
		writeFileSync(this.transcript, "");
	}

	get transcript(): string {
		return join(project.base, `${this.id}.jsonl`);
	}

	get record(): string {
		return sessionFile(join(project.base, "data"), this.id);
	}

	request(question: Question) {
		const { id, transcript, memory, turnRuns, backgroundWork, lastRow } = this;
		return { cwd: project.dir, sessionId: id, transcript, dataDir: join(project.base, "data"), memory, turnRuns, backgroundWork, lastRow, question };
	}

	ask(question: Question): Reply {
		const reply = answer(this.request(question));
		this.memory = reply.memory;
		return reply;
	}

	type(line: string): Reply {
		const [name, ...args] = line.slice(1).split(" ");
		return this.ask({ kind: "command", name: name as "proceed" | "workflow", args: args.join(" ") });
	}

	advance(state: State): Reply {
		return this.ask({ kind: "advance", state });
	}

	judge(tool: string, input: Record<string, unknown> = {}, isReadOnly = false): Verdict {
		return this.ask({ kind: "judge", call: { tool, input, isReadOnly } }).verdict!;
	}

	get mode(): string {
		return this.ask({ kind: "look" }).view!.mode;
	}

	to(state: State): this {
		const routes: Record<State, () => void> = {
			S1: () => {},
			S2: () => void this.type("/proceed"),
			S3: () => void this.to("S2").type("/proceed"),
			S4: () => void this.to("S3").advance("S4"),
			S5: () => void this.type("/proceed q"),
			S4Q: () => void this.to("S5").type("/proceed"),
			S6: () => void this.to("S4").advance("S6"),
			S7: () => void this.to("S6").type("/proceed"),
		};
		routes[state]();
		assert.equal(this.mode, state);
		return this;
	}
}

function fresh(): void {
	project.remove();
	project = new Project();
	process.env[STORE_DIR] = project.storeDir;
}

const at = (path: string) => join(project.dir, path);
const write = (path: string, content = "text\n"): ToolCall => ({ tool: "Write", input: { file_path: at(path), content }, isReadOnly: false });
const edit = (path: string, old_string: string, new_string: string, more = {}): ToolCall => ({
	tool: "Edit",
	input: { file_path: at(path), old_string, new_string, ...more },
	isReadOnly: false,
});

specTest(
	"every state against every kind of tool",
	[
		covers(
			"claude-plugin.md",
			"The shell tool is Claude Code's own `Bash` in every state.",
			"Where the shell needs approval, the plugin runs a command without approval when the `Bash` tool's own check classifies the command as read-only.",
			"The human approves every other command.",
			"The state decides whether a tool call runs, needs approval or is refused.",
			"Where the shell is free, the agent's edits and commands run without a prompt.",
			"The plugin disables `EnterPlanMode` in every state.",
			"The tool that starts a subagent is read-only.",
		),
		covers("harness.md", "The harness MAY run a command without that approval when program code, not a model, classifies the command as read-only."),
	],
	() => {
		const calls = (): Record<string, ToolCall> => ({
			spec: write("specs/new.md"),
			plan: write("PLAN.md"),
			code: edit("src/code.ts", "export", "import"),
			reading: { tool: "Bash", input: { command: "ls" }, isReadOnly: true },
			writing: { tool: "Bash", input: { command: "touch a" }, isReadOnly: false },
			declared: { tool: "mcp__docs__search", input: {}, isReadOnly: true },
			subagent: { tool: "Agent", input: {}, isReadOnly: false },
			fetch: { tool: "WebFetch", input: {}, isReadOnly: false },
			unknown: { tool: "mcp__docs__create", input: {}, isReadOnly: false },
			notebook: { tool: "NotebookEdit", input: {}, isReadOnly: false },
			planMode: { tool: "EnterPlanMode", input: {}, isReadOnly: true },
			own: { tool: "workflow_advance", input: { state: "S4" }, isReadOnly: false },
		});
		const reads = { reading: "allow", writing: "ask", declared: "allow", subagent: "allow", fetch: "allow", unknown: "deny", notebook: "deny", planMode: "deny", own: "allow" };
		const readOnly = { spec: "deny", plan: "deny", code: "deny", ...reads };
		const free = { ...Object.fromEntries(Object.keys(calls()).map((name) => [name, "allow"])), planMode: "deny" };
		const expected: Record<State, Record<string, string>> = {
			S1: readOnly,
			S2: { ...readOnly, spec: "allow" },
			S3: { ...readOnly, plan: "allow" },
			S4: free,
			S5: readOnly,
			S4Q: free,
			S6: readOnly,
			S7: Object.fromEntries(Object.keys(calls()).map((name) => [name, "deny"])),
		};
		for (const state of STATES) {
			const session = new Session().to(state);
			const verdicts = Object.fromEntries(Object.entries(calls()).map(([name, call]) => [name, session.ask({ kind: "judge", call }).verdict!]));
			assert.deepEqual(Object.fromEntries(Object.entries(verdicts).map(([name, { decision }]) => [name, decision])), expected[state], state);
			for (const { decision, reason } of Object.values(verdicts)) assert.equal(reason !== "", decision === "deny" || decision === "ask");
			fresh();
		}
	},
);

plainTest("in S2, a write that leaves the spec set or empties a spec is refused, by whatever path", () => {
	const session = new Session().to("S2");
	const verdict = (call: ToolCall) => session.ask({ kind: "judge", call }).verdict!.decision;
	symlinkSync(at("src/code.ts"), at("specs/link.md"));
	project.write("specs/dots.md", "...\n");
	assert.equal(verdict(edit("specs/feature.md", "# Feature", "# Other")), "allow");
	assert.equal(verdict(write("specs/link.md")), "deny");
	assert.equal(verdict(write("specs/../src/new.md")), "deny");
	assert.equal(verdict(write("specs/feature.md", " \n")), "deny");
	assert.equal(verdict(edit("specs/feature.md", "# Feature", "")), "deny");
	assert.equal(verdict(edit("specs/dots.md", ".", "", { replace_all: true })), "deny");
	assert.equal(verdict(edit("specs/dots.md", ".", "")), "allow");
	for (const path of ["specs/new.md", "@specs/new.md", "~/new.md", "file:///new.md", ""]) {
		assert.equal(session.judge("Write", { file_path: path, content: "x" }).decision, "deny", path);
	}
});

specTest(
	"in repair mode and while the workflow is off, the plugin refuses no call",
	[covers("claude-plugin.md", "In repair mode and while the workflow is off, the plugin itself refuses no tool call.")],
	() => {
		const calls = () => [write("src/code.ts"), { tool: "EnterPlanMode", input: {}, isReadOnly: true }, { tool: "mcp__docs__create", input: {}, isReadOnly: false }];
		for (const [line, decision] of [["/workflow repair", "allow"], ["/workflow disable", "none"]] as const) {
			for (const state of STATES) {
				const session = new Session().to(state);
				session.type(line);
				for (const call of calls()) assert.equal(session.ask({ kind: "judge", call }).verdict!.decision, decision, `${line} in ${state}`);
				fresh();
			}
		}
	},
);

plainTest("a whole iteration: every accepted event answers with its message, and the plan ends in the archive", () => {
	const session = new Session();
	const started = session.type("/proceed");
	assert.match(started.message!, /^Workflow: now S2 \(SPEC\) in the project scope, iteration 1\./);
	assert.equal(started.startsTurn, true);
	assert.deepEqual(readStored(project.paths().stored).open?.harness, "claude");
	assert.equal(readStored(project.paths().stored).open?.sessionPath, session.transcript);
	assert.match(session.type("/proceed").message!, /now S3/);
	const ready = session.advance("S4");
	assert.deepEqual(ready.answer, { text: ready.message, isError: false });
	session.backgroundWork = true;
	const early = session.advance("S6");
	assert.equal(early.message, null);
	assert.equal(early.answer!.isError, true);
	assert.match(early.answer!.text, /MUST NOT have running background work/);
	session.backgroundWork = false;
	assert.equal(session.advance("S6").answer!.isError, false);
	const notes = session.type("/proceed").view!;
	assert.equal(notes.chat, false);
	assert.deepEqual(notes.selector?.choices.map(({ event }) => event), ["human: done reflecting", "human: work on the workflow"]);
	assert.ok(project.has("archive/PLAN-1.md"));
	const back = session.ask({ kind: "choose", event: "human: done reflecting" });
	assert.match(back.message!, /now S1/);
	assert.equal(back.view!.selector, null);
	assert.equal(readStored(project.paths().stored).open, null);
});

plainTest("a refused event says why, to the human alone, and changes nothing", () => {
	const session = new Session().to("S2");
	const before = project.snapshot();
	session.turnRuns = true;
	for (const line of ["/proceed", "/proceed n", "/workflow improve", "/workflow disable"]) {
		const { message, notices, startsTurn } = session.type(line);
		assert.equal(message, null, line);
		assert.equal(startsTurn, false);
		assert.match(notices[0]!.text, /A turn runs, or Claude Code compacts/);
	}
	session.turnRuns = false;
	assert.match(session.type("/proceed now").notices[0]!.text, /is no workflow command/);
	assert.deepEqual(project.snapshot(), before);
	assert.equal(session.mode, "S2");
});

plainTest("a second Claude session is blocked, and /proceed s takes the human to the owner, which says so once", () => {
	const owner = new Session("owner").to("S3");
	const other = new Session("other");
	const refused = other.type("/proceed");
	assert.match(refused.notices[0]!.text, /Session owner works on iteration 1/);
	assert.equal(refused.view!.badge.colour, "#e5342b");
	const left = other.type("/proceed s");
	assert.equal(left.travel, "owner");
	assert.equal(left.message, null);
	owner.memory = left.memory; // One process: the mod keeps the memory while Claude Code changes the session.
	const arrived = owner.ask({ kind: "look" });
	assert.match(arrived.message!, /S3 \(PLAN\)/);
	assert.equal(arrived.memory.arrival, null);
	assert.equal(owner.ask({ kind: "look" }).message, null);

	rmSync(owner.transcript);
	const lost = other.type("/proceed s");
	assert.equal(lost.travel, null);
	assert.equal(lost.view!.mode, "repair");
});

/** What pi would have on the same project. */
function piSession(id: string): Harness {
	return new Harness({
		cwd: project.dir,
		storeDir: project.storeDir,
		sessionId: id,
		sessionPath: join(project.base, `${id}.jsonl`),
		session: newSession(),
		memory: newMemory(),
		triggers: TRIGGERS,
		host: PI_HOST,
		save: () => {},
		stored: () => null,
		canOpen: () => true,
		turnRuns: () => false,
		backgroundWork: () => false,
	});
}

plainTest("a pi session and a Claude session block each other, and neither offers to open the other", () => {
	const pi = piSession("in-pi");
	pi.fire("human: proceed");
	const claude = new Session();
	assert.match(claude.type("/proceed").notices[0]!.text, /The pi session in-pi works on iteration 1 .*Resume that session in pi\./);
	const refused = claude.type("/proceed s");
	assert.equal(refused.travel, null);
	assert.match(refused.notices[0]!.text, /A pi session, in-pi, owns .* Resume that session in pi\./);
	assert.equal(refused.view!.mode, "S1");

	pi.fire("human: abandon");
	claude.to("S2");
	const outcome = pi.fire("human: go to owner");
	assert.equal(outcome.kind, "unchanged");
	assert.match(outcome.kind === "unchanged" ? outcome.reason : "", /A Claude Code session, me, owns/);
	assert.equal(pi.mode, "S1");
});

plainTest("an unreadable stored iteration leads to repair mode, and the call that finds it does not run", () => {
	const session = new Session().to("S4");
	writeFileSync(project.paths().stored, "{");
	const found = session.ask({ kind: "judge", call: write("src/code.ts") });
	assert.equal(found.verdict!.decision, "deny");
	assert.match(found.message!, /REPAIR/);
	assert.equal(found.view!.mode, "repair");
	assert.equal(session.judge("Write", { file_path: at("src/code.ts"), content: "x" }).decision, "allow");
});

plainTest("a session without a record is new, and nobody overwrites a record that cannot be read", () => {
	const session = new Session().to("S2");
	rmSync(session.record);
	assert.equal(new Session().ask({ kind: "look" }).view!.mode, "repair", "it owns an iteration it does not know");
	for (const text of ["{", '{"version":1}', '{"version":9,"current":"project","places":{}}']) {
		mkdirSync(join(project.base, "data/sessions"), { recursive: true });
		writeFileSync(session.record, text);
		const again = new Session();
		assert.equal(again.ask({ kind: "look" }).view!.mode, "repair", text);
		again.type("/workflow repair");
		assert.equal(readFileSync(session.record, "utf8"), text);
	}
});

specTest(
	"a rewind may not pass the latest accepted event, and an allowed one changes nothing",
	[
		covers(
			"claude-plugin.md",
			"A rewind takes the conversation of a session back to an earlier message.",
			"The plugin refuses a rewind to a point before the session's latest accepted event.",
			"An allowed rewind changes neither scope's state nor any open iteration.",
		),
	],
	() => {
		const session = new Session();
		const rewind = (known: string[], kept: string[]) => session.ask({ kind: "rewind", known, kept }).refusal;
		assert.equal(rewind(["a", "b"], []), null, "no event yet");
		session.lastRow = "b";
		session.type("/proceed");
		session.lastRow = "c";
		session.turnRuns = true;
		session.type("/proceed"); // Refused, so it moves no marker.
		session.turnRuns = false;
		const before = { files: project.snapshot(), record: readFileSync(session.record, "utf8") };
		assert.match(rewind(["a", "b", "c", "d"], ["a"])!, /latest workflow event/);
		assert.equal(rewind(["a", "b", "c", "d"], ["a", "b"]), null);
		assert.equal(rewind(["c", "d"], ["c"]), null, "a compaction has dropped the event's row");
		assert.deepEqual({ files: project.snapshot(), record: readFileSync(session.record, "utf8") }, before);
		assert.equal(session.mode, "S2");
		session.type("/workflow disable");
		assert.equal(rewind(["a", "b", "c", "d"], ["a"]), null);
	},
);

specTest(
	"the agent reads in S1 and S2 to ask through AskUserQuestion, and how Bash works where the shell needs approval",
	[prompts("claude-plugin.md", "In `S1` and `S2`, the agent SHOULD ask a question that has a few clear answers through `AskUserQuestion`.")],
	() => {
		for (const state of STATES) {
			const { section } = new Session().to(state).ask({ kind: "look" }).view!;
			assert.equal(section.includes(CLAUDE_TEXT.questions[0]), state === "S1" || state === "S2", state);
			assert.equal(section.includes(CLAUDE_HOST.shellLines[0]!), ["S1", "S2", "S3", "S5", "S6"].includes(state), state);
			assert.doesNotMatch(section, /bash_approved|\bpi\b/);
			fresh();
		}
	},
);

specTest(
	"the stored iterations lie in ~/.workflow, or where WORKFLOW_DIR says",
	[covers("artifacts.md", "For every harness, `<workflow-dir>` is `~/.workflow`, unless the environment variable `WORKFLOW_DIR` names another folder.")],
	() => {
		const home = process.env.HOME;
		try {
			process.env.HOME = project.base;
			const folders: [string | undefined, string][] = [
				[undefined, join(project.base, ".workflow")],
				["~/elsewhere", join(project.base, "elsewhere")],
				["~", project.base],
				[join(project.base, "named"), join(project.base, "named")],
			];
			for (const [folder, expected] of folders) {
				if (folder === undefined) delete process.env[STORE_DIR];
				else process.env[STORE_DIR] = folder;
				assert.equal(workflowDir(), expected);
				for (const file of new Session().ask({ kind: "look" }).view!.stored) assert.equal(dirname(file), expected, `${folder}`);
			}
		} finally {
			process.env.HOME = home;
		}
	},
);

plainTest("as a process: one answer on stdout, and an error leaves stdout empty and a code behind", () => {
	const run = (input: string) => spawnSync(process.execPath, [join(PLUGIN_ROOT, "src/claude/host.ts")], { input, encoding: "utf8" });
	const good = run(JSON.stringify(new Session().request({ kind: "look" })));
	assert.equal(good.status, 0, good.stderr);
	assert.equal((JSON.parse(good.stdout) as Reply).view!.mode, "S1");
	for (const input of ["", "{", "{}"]) {
		const bad = run(input);
		assert.notEqual(bad.status, 0);
		assert.equal(bad.stdout, "");
	}
	assert.equal(existsSync(join(project.base, "data")), false, "a look stores nothing");
});

plainTest("the mod completes the words that the harness knows", () => {
	assert.deepEqual(WORDS, WORKFLOW.map(({ word, description }) => ({ word, description })));
});
