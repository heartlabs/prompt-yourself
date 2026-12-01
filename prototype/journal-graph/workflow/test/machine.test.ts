import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
	ADVANCE_TOOL,
	GATED_SHELL_TOOL,
	ITERATION_STATES,
	QUICK_PASS_STATES,
	advanceEdges,
	advanceTargets,
	canOwnIteration,
	chatEffect,
	handoverFor,
	label,
	labelColor,
	parseCommandArg,
	policy,
	noticeFor,
	resolve,
	resolveAdvance,
	statePrompt,
	switchLine,
	validCommands,
	type CommandArg,
	type State,
	STATES,
} from "../src/machine.ts";

const ARGS: CommandArg[] = ["", "q", "n", "s"];
/** An iteration is open: a plan exists or can be written. */
const OPEN = { iterationOpen: true };
/** The quick-pass path: no plan, no spec, no iteration. */
const QUICK = { iterationOpen: false };

describe("command table", () => {
	test("every state and argument has a defined outcome", () => {
		for (const state of STATES) {
			for (const arg of ARGS) {
				const outcome = resolve(state, arg);
				assert.ok(
					["move", "start-iteration", "abort", "switch", "selector", "error"].includes(outcome.kind),
					`${state} ${arg} → ${outcome.kind}`,
				);
			}
		}
	});

	test("forward steps match the README", () => {
		assert.deepEqual(resolve("IDLE", ""), { kind: "move", to: "S1" });
		assert.deepEqual(resolve("S1", ""), { kind: "start-iteration", to: "S2" });
		assert.deepEqual(resolve("S2", ""), { kind: "move", to: "S3" });
		assert.deepEqual(resolve("S5", ""), { kind: "move", to: "S4" });
		assert.deepEqual(resolve("S6", ""), { kind: "move", to: "S7" });
		assert.deepEqual(resolve("S7", ""), { kind: "selector" });
		// S8 is repair mode: it has no way out and is not a forward step from anywhere.
		assert.equal(resolve("S8", "").kind, "error");
	});

	test("agent-owned states reject /proceed but accept /proceed n", () => {
		for (const state of ["S3", "S4"] as const) {
			assert.equal(resolve(state, "").kind, "error");
			assert.deepEqual(resolve(state, "n"), { kind: "abort", to: "S1" });
		}
	});

	test("/proceed q short-circuits at IDLE, S1 and S6", () => {
		assert.deepEqual(resolve("IDLE", "q"), { kind: "move", to: "S5" });
		assert.deepEqual(resolve("S1", "q"), { kind: "move", to: "S5" });
		assert.deepEqual(resolve("S6", "q"), { kind: "move", to: "S5" });
		for (const state of ["S2", "S3", "S4", "S5", "S7", "S8"] as const) {
			assert.equal(resolve(state, "q").kind, "error", state);
		}
	});

	test("/proceed n aborts the iteration from S1–S6 and nowhere else", () => {
		for (const state of ["S1", "S2", "S3", "S4", "S5", "S6"] as const) {
			assert.deepEqual(resolve(state, "n"), { kind: "abort", to: "S1" }, state);
		}
		for (const state of ["IDLE", "S7", "S8"] as const) {
			assert.equal(resolve(state, "n").kind, "error", state);
		}
	});

	test("/proceed s is never an error at the machine level", () => {
		for (const state of STATES) assert.deepEqual(resolve(state, "s"), { kind: "switch" });
	});

	test("argument parsing rejects junk", () => {
		assert.equal(parseCommandArg(""), "");
		assert.equal(parseCommandArg(" q "), "q");
		assert.equal(parseCommandArg("n"), "n");
		assert.equal(parseCommandArg("s"), "s");
		assert.equal(parseCommandArg("x"), null);
		assert.equal(parseCommandArg("q extra"), null);
	});

	test("validCommands lists only what applies", () => {
		const open = { iterationOpen: true };
		const idle = { iterationOpen: false };
		assert.match(validCommands("S3", open), /workflow|switch/);
		assert.match(validCommands("IDLE", idle), /\/proceed → S1/);
		assert.match(validCommands("IDLE", idle), /\/proceed q → S5/);
		assert.doesNotMatch(validCommands("IDLE", idle), /\/proceed n/);
		// Abandoning needs a pass to abandon, and S1 only has one mid-iteration.
		assert.match(validCommands("S1", open), /\/proceed n → abandon the current pass/);
		assert.doesNotMatch(validCommands("S1", idle), /\/proceed n/);
		assert.match(validCommands("S5", idle), /\/proceed n → abandon the current pass/, "a quick pass can be abandoned");
		assert.match(validCommands("S4", idle), /\/proceed n/);
	});
});

describe("chat effect", () => {
	test("IDLE starts, S7 swallows, everything else is conversation", () => {
		assert.equal(chatEffect("IDLE"), "start");
		for (const state of ["S1", "S2", "S3", "S4", "S5", "S6", "S8"] as const) {
			assert.equal(chatEffect(state), "chat", state);
		}
		assert.equal(chatEffect("S7"), "swallow");
	});
});

describe("handover", () => {
	test("a human gate into an agent-owned state starts a turn", () => {
		assert.ok(handoverFor("S1", "S2"));
		assert.ok(handoverFor("S2", "S3"));
		assert.ok(handoverFor("S5", "S4"));
		// Nothing hands over into S8 any more: repair mode is entered, never moved to.
		for (const from of STATES) assert.equal(handoverFor(from, "S8"), null, `into S8 from ${from}`);
	});

	test("every other command-driven change is a notice, except into IDLE", () => {
		const opts = { scope: "project", quickPass: false } as const;
		for (const from of STATES) {
			for (const arg of ARGS) {
				const outcome = resolve(from, arg);
				if (outcome.kind !== "move" && outcome.kind !== "start-iteration" && outcome.kind !== "abort") continue;
				const to = outcome.to;
				const moved = from !== to;
				const turn = handoverFor(from, to) !== null;
				const notice = noticeFor(from, to, opts);
				const silent = !moved || to === "IDLE" || to === "S8";
				const where = `${from} --${arg || "/proceed"}--> ${to}`;
				assert.equal(turn && notice !== null, false, `not both: ${where}`);
				assert.equal(notice === null, turn || silent, where);
			}
		}
	});

	test("a notice names the destination through the badge label", () => {
		const notice = noticeFor("IDLE", "S5", { scope: "workflow", quickPass: false }) ?? "";
		assert.match(notice, /Workflow moved to S5 \(QUICK · WORKFLOW\)\./);
		assert.match(notice, /describes the fix/);
		assert.equal(noticeFor("S1", "S1", { scope: "project", quickPass: false }), null, "no move, no line");
	});

	test("agent-owned and human-owned moves do not", () => {
		assert.equal(handoverFor("S3", "S4"), null, "advance happens inside a turn");
		assert.equal(handoverFor("S4", "S6"), null);
		assert.equal(handoverFor("S3", "S1"), null, "backward advance also happens inside a turn");
		assert.equal(handoverFor("S4", "S3"), null);
		assert.equal(handoverFor("S6", "S7"), null);
		assert.equal(handoverFor("S7", "IDLE"), null);
		assert.equal(handoverFor("IDLE", "S1"), null);
		assert.equal(handoverFor("IDLE", "S5"), null, "S5 chat reaches the agent");
		assert.equal(handoverFor("S6", "S5"), null);
		assert.equal(handoverFor("S8", "IDLE"), null);
	});
});

describe("policy", () => {
	test("only S4 and S8 have free shell", () => {
		for (const state of STATES) {
			assert.equal(policy(state).shell === "free", state === "S4" || state === "S8", state);
		}
	});

	test("only S2, S3, S4 and S8 may edit", () => {
		const editable = STATES.filter((state) => policy(state).edit !== "none");
		assert.deepEqual(editable, ["S2", "S3", "S4", "S8"]);
		assert.equal(policy("S2").edit, "specs");
		assert.equal(policy("S3").edit, "plan");
		assert.equal(policy("S4").edit, "any");
		assert.equal(policy("S8").edit, "workflow");
	});

	test("only S3 and S4 may advance", () => {
		const advancing = STATES.filter((state) => policy(state).advance);
		assert.deepEqual(advancing, ["S3", "S4"]);
	});
});

describe("agent-owned gates", () => {
	test("only S3 and S4 have edges, and the edges are the two exits of the spec", () => {
		const withEdges = STATES.filter((state) => advanceEdges(state, OPEN).length > 0);
		assert.deepEqual(withEdges, ["S3", "S4"]);
		assert.deepEqual(
			advanceEdges("S3", OPEN).map((edge) => edge.to),
			["S1", "S4"],
		);
		assert.deepEqual(
			advanceEdges("S4", OPEN).map((edge) => edge.to),
			["S3", "S6"],
		);
	});

	test("a quick pass cannot go back to planning", () => {
		assert.deepEqual(
			advanceEdges("S4", QUICK).map((edge) => edge.to),
			["S6"],
		);
		const outcome = resolveAdvance("S4", "S3", QUICK);
		assert.equal(outcome.kind, "error");
		if (outcome.kind === "error") assert.match(outcome.message, /holds no iteration/);
		// The forward step still works, and S3 keeps both edges.
		assert.deepEqual(resolveAdvance("S4", "S6", QUICK), { kind: "move", to: "S6" });
		assert.deepEqual(resolveAdvance("S4", "", QUICK), { kind: "move", to: "S6" });
		assert.deepEqual(advanceEdges("S3", QUICK).map((edge) => edge.to), ["S1", "S4"]);
	});

	test("the target is explicit, and no target means the forward step", () => {
		assert.deepEqual(resolveAdvance("S3", "S4", OPEN), { kind: "move", to: "S4" });
		assert.deepEqual(resolveAdvance("S3", "S1", OPEN), { kind: "move", to: "S1" });
		assert.deepEqual(resolveAdvance("S4", "S6", OPEN), { kind: "move", to: "S6" });
		assert.deepEqual(resolveAdvance("S4", "S3", OPEN), { kind: "move", to: "S3" });
		assert.deepEqual(resolveAdvance("S3", undefined, OPEN), { kind: "move", to: "S4" });
		assert.deepEqual(resolveAdvance("S4", "", OPEN), { kind: "move", to: "S6" });
	});

	test("a target that is not an edge is an error naming the allowed ones", () => {
		for (const from of ["S3", "S4"] as const) {
			for (const to of STATES) {
				if (advanceEdges(from, OPEN).some((edge) => edge.to === to)) continue;
				const outcome = resolveAdvance(from, to, OPEN);
				assert.equal(outcome.kind, "error", `${from} → ${to}`);
			}
		}
		const outcome = resolveAdvance("S3", "S6", OPEN);
		assert.equal(outcome.kind, "error");
		if (outcome.kind === "error") {
			assert.match(outcome.message, /cannot move S3/);
			assert.match(outcome.message, /S1 \(something is unclear or out of spec\)/);
			assert.match(outcome.message, /S4 \(the plan is unambiguous\)/);
		}
	});

	test("states without an edge cannot advance at all", () => {
		for (const state of STATES) {
			if (state === "S3" || state === "S4") continue;
			assert.equal(resolveAdvance(state, "S1", OPEN).kind, "error", state);
			assert.equal(resolveAdvance(state, undefined, OPEN).kind, "error", state);
		}
	});

	test("advanceTargets lists what a state allows", () => {
		assert.match(advanceTargets("S3", OPEN), /^S1 .*, S4 /);
		assert.match(advanceTargets("S4", OPEN), /^S3 .*, S6 /);
		assert.match(advanceTargets("S4", QUICK), /^S6 /);
		assert.equal(advanceTargets("S1", OPEN), "");
	});
});

describe("labels and iteration bookkeeping", () => {
	test("label colours are per state, and blocked/repair win", () => {
		assert.equal(labelColor("IDLE", { blocked: false, repair: false }), "muted");
		assert.equal(labelColor("S3", { blocked: false, repair: false }), "accent");
		assert.equal(labelColor("S4", { blocked: false, repair: false }), "success");
		assert.equal(labelColor("S6", { blocked: false, repair: false }), "warning");
		assert.equal(labelColor("S8", { blocked: false, repair: false }), "error");
		assert.equal(labelColor("S1", { blocked: true, repair: false }), "error");
		assert.equal(labelColor("S3", { blocked: false, repair: true }), "error");
	});

	test("labels", () => {
		assert.equal(label("S3", { repair: false }), "S3 (PLAN)");
		assert.equal(label("S1", { repair: false }), "S1 (ALIGN)");
		assert.equal(label("S8", { repair: false }), "S8 (REPAIR)");
		assert.equal(label("S5", { repair: false }), "S5 (QUICK)");
		assert.equal(label("IDLE", { repair: false }), "IDLE");
		assert.equal(label("S3", { repair: true }), "S8 (REPAIR)");
	});

	test("the workflow scope is marked, the project scope is not", () => {
		assert.equal(label("S3", { repair: false, scope: "workflow" }), "S3 (PLAN · WORKFLOW)");
		assert.equal(label("S3", { repair: false, scope: "project" }), "S3 (PLAN)");
		assert.equal(label("IDLE", { repair: false, scope: "workflow" }), "IDLE (WORKFLOW)");
		// The scope word comes before the quick-pass marker, and repair outranks both.
		assert.equal(
			label("S4", { repair: false, quickPass: true, scope: "workflow" }),
			"S4 (IMPLEMENT · WORKFLOW · NO ITERATION)",
		);
		assert.equal(label("S4", { repair: true, scope: "workflow" }), "S8 (REPAIR)");
	});

	test("labels mark a quick pass only where one can be live", () => {
		assert.equal(label("S4", { repair: false, quickPass: true }), "S4 (IMPLEMENT · NO ITERATION)");
		assert.equal(label("S5", { repair: false, quickPass: true }), "S5 (QUICK · NO ITERATION)");
		assert.equal(label("S6", { repair: false, quickPass: true }), "S6 (TEST · NO ITERATION)");
		// An iteration of our own is not a quick pass.
		assert.equal(label("S4", { repair: false, quickPass: false }), "S4 (IMPLEMENT)");
		// States outside S4–S6 have no quick pass to mark.
		assert.equal(label("S3", { repair: false, quickPass: true }), "S3 (PLAN)");
		assert.equal(label("S8", { repair: false, quickPass: true }), "S8 (REPAIR)");
		assert.equal(label("IDLE", { repair: false, quickPass: true }), "IDLE");
		// Repair outranks the marker.
		assert.equal(label("S4", { repair: true, quickPass: true }), "S8 (REPAIR)");
	});

	test("an iteration may be open in S1–S6, and only starting an iteration writes it", () => {
		// S8 is repair mode: it never takes an iteration, so a record naming it is impossible.
		assert.deepEqual(
			STATES.filter((state) => canOwnIteration(state)),
			["S1", "S2", "S3", "S4", "S5", "S6"],
		);

		// The iteration record exists only while an iteration is open, so entering a quick pass
		// never takes it.
		const iterationMoves = STATES.filter((state) => resolve(state, "").kind === "start-iteration");
		assert.deepEqual(iterationMoves, ["S1"], "starting an iteration is the only move that writes the record");
		assert.deepEqual(resolve("IDLE", "q"), { kind: "move", to: "S5" });

		// Where the state proves an iteration, and where a session without a record is a quick pass.
		assert.deepEqual(ITERATION_STATES, ["S2", "S3"]);
		assert.deepEqual(QUICK_PASS_STATES, ["S4", "S5", "S6"]);
	});
});

describe("prompt", () => {
	const ctx = {
		blockedBy: null,
		repair: false,
		scope: "project" as const,
		scopeRoot: "/repo",
		specsDir: "/repo/specs/",
		planFile: "/repo/PLAN.md",
		workflowDir: "/repo/workflow/",
		otherScope: { scope: "workflow" as const, state: "IDLE" as const, iteration: null },
		iteration: null,
	};

	test("names the state and its exit mechanism", () => {
		assert.match(statePrompt("S2", ctx), /Workflow state: S2/);
		assert.match(statePrompt("S2", ctx), /directly under \/repo\/specs\//);
		assert.match(statePrompt("S3", ctx), new RegExp(ADVANCE_TOOL));
		assert.match(statePrompt("S1", ctx), new RegExp(GATED_SHELL_TOOL));
		assert.doesNotMatch(statePrompt("S4", ctx), new RegExp(GATED_SHELL_TOOL));
	});

	test("the state is named once", () => {
		assert.doesNotMatch(statePrompt("S3", ctx), /Current state:/);
		assert.equal(statePrompt("S3", ctx).match(/Workflow state: S3/g)?.length, 1);
	});

	test("S1 asks for the readiness report, S2–S4 say a message moves nothing", () => {
		assert.match(statePrompt("S1", ctx), /say so and stop/);
		for (const state of ["S2", "S3", "S4"] as const) {
			const prompt = statePrompt(state, ctx);
			assert.doesNotMatch(prompt, /returns to S1/, state);
			assert.match(prompt, /does not move the state/, state);
		}
		assert.match(statePrompt("S2", ctx), /edit in place/);
		assert.match(statePrompt("S3", ctx), /your judgement/);
	});

	test("S3 and S4 name the call, including the backward edge", () => {
		assert.match(statePrompt("S3", ctx), /workflow_advance\(\{ state: "S4" \}\)/);
		assert.match(statePrompt("S3", ctx), /workflow_advance\(\{ state: "S1" \}\)/);
		assert.match(statePrompt("S4", ctx), /workflow_advance\(\{ state: "S6" \}\)/);
		assert.match(statePrompt("S4", ctx), /workflow_advance\(\{ state: "S3" \}\)/);
		assert.match(statePrompt("S3", ctx), /Allowed targets: S1 .*, S4 /);
		assert.doesNotMatch(statePrompt("S5", ctx), new RegExp(ADVANCE_TOOL));
	});

	test("every state names the way out of the workflow", () => {
		for (const state of STATES) {
			assert.match(statePrompt(state, ctx), /\/workflow improve/, state);
		}
	});

	test("the gated states discourage the shell, the free ones do not", () => {
		const rules = [/last resort/, /Ask at the end/, /later state/];
		for (const state of ["IDLE", "S1", "S2", "S3", "S5", "S6", "S7"] as const) {
			const prompt = statePrompt(state, ctx);
			for (const rule of rules) assert.match(prompt, rule, state);
		}
		for (const state of ["S4", "S8"] as const) {
			const prompt = statePrompt(state, ctx);
			for (const rule of rules) assert.doesNotMatch(prompt, rule, state);
			assert.match(prompt, /- Shell: available\./, state);
		}
		for (const rule of rules) {
			assert.equal(statePrompt("S2", ctx).match(new RegExp(rule.source, "g"))?.length, 1, rule.source);
		}
	});

	test("S3 plans the commands instead of running them", () => {
		assert.match(statePrompt("S3", ctx), /may name the bash commands the work needs/);
	});

	test("blocked and repair variants are explicit", () => {
		const blocked = statePrompt("S1", {
			...ctx,
			blockedBy: { state: "S3", sessionId: "abcdef1234" },
		});
		assert.match(blocked, /Blocked: session abcdef12/);
		const repair = statePrompt("S3", { ...ctx, repair: true });
		assert.match(repair, /REPAIR MODE/);
		assert.match(repair, /\/workflow disable/);
	});

	test("every state produces a prompt", () => {
		for (const state of STATES) {
			const prompt = statePrompt(state, ctx);
			assert.ok(prompt.length > 40, state);
			assert.match(prompt, /Must not:/, state);
		}
	});
});

describe("scope switching", () => {
	test("a switch writes one line for S1–S7 and nothing for IDLE", () => {
		for (const state of ["S1", "S2", "S3", "S4", "S5", "S6", "S7"] as const) {
			assert.ok(switchLine("workflow", state, false), state);
		}
		for (const state of ["IDLE", "S8"] as const) {
			assert.equal(switchLine("workflow", state, false), null, state);
		}
	});

	test("the line names the scope and the state, and claims no start", () => {
		for (const state of ["S1", "S2", "S3", "S4"] as const) {
			const line = switchLine("workflow", state, false) ?? "";
			assert.match(line, /Switched to the workflow scope, still in S\d/, state);
			assert.doesNotMatch(line, /started/, state);
		}
		assert.match(switchLine("project", "S1", false) ?? "", /Switched to the project scope/, "the scope is a parameter");
		assert.match(switchLine("workflow", "S1", false) ?? "", /next message is the go/);
		for (const state of ["S2", "S3", "S4"] as const) {
			assert.match(switchLine("workflow", state, false) ?? "", /on disk is unchanged/, state);
		}
	});

	test("S5–S7 keep the state's own notice sentence", () => {
		const sentences = { S5: /human describes the fix/, S6: /tests the result by hand/, S7: /selector owns the input/ };
		for (const [state, sentence] of Object.entries(sentences) as [keyof typeof sentences, RegExp][]) {
			const line = switchLine("workflow", state, false) ?? "";
			assert.match(line, /Switched to the workflow scope, still in/, state);
			assert.match(line, sentence, state);
		}
	});
});

describe("the prompt names its scope", () => {
	const ctx = {
		blockedBy: null,
		repair: false,
		scope: "workflow" as const,
		scopeRoot: "/repo/workflow",
		specsDir: "/repo/workflow/specs/",
		planFile: "/repo/workflow/PLAN.md",
		workflowDir: "/repo/workflow/",
		otherScope: { scope: "project" as const, state: "S4" as const, iteration: 3 },
		iteration: 1,
	};

	test("the header and the paths are the current scope's", () => {
		const prompt = statePrompt("S3", ctx);
		assert.match(prompt, /## Workflow state: S3 · iteration 1 · scope workflow/);
		assert.match(prompt, /\/repo\/workflow\/PLAN\.md/);
		assert.match(prompt, /The other scope is project, in S4 · iteration 3/);
	});

	test("without a scope (repair) nothing is claimed about one", () => {
		const prompt = statePrompt("S3", { ...ctx, repair: true, scope: null, otherScope: null });
		assert.doesNotMatch(prompt, /scope workflow/);
		assert.doesNotMatch(prompt, /other scope/);
	});
});
