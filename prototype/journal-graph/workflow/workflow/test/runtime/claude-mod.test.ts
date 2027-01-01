/**
 * The mod for Claude Code, checked by Claude Code's own tools. Its tests run inside Claude Code's test
 * kit, `src/claude/mod/hooks/register.test.tsx`, because the mod runs nowhere else. Here each of them
 * names the requirements it covers.
 *
 * Needs `claude` on the `PATH`. Starts no session and asks no model.
 */

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { PLUGIN_ROOT } from "../support/project.ts";
import { covers, plainTest, type Quote, specTest } from "../support/spec-test.ts";

const MOD = join(PLUGIN_ROOT, "src/claude/mod");

function claude(...args: string[]) {
	const { error, status, stdout, stderr } = spawnSync("claude", ["plugin", ...args, MOD], { encoding: "utf8" });
	if (error) throw new Error(`the mod cannot be tested without \`claude\` on the PATH: ${error.message}`);
	return { status, stdout, output: stdout + stderr };
}

let ran: { output: string; passed: Set<string> } | null = null;

function kit() {
	if (!ran) {
		const { output } = claude("test");
		ran = { output, passed: new Set([...output.matchAll(/^\(pass\) (.*) \[[\d.]+ms\]$/gm)].map(([, name]) => name!)) };
	}
	return ran;
}

const named = new Set<string>();

/** One test of the kit, by its exact name. */
function kitTest(name: string, ...quotes: Quote[][]): void {
	named.add(name);
	const run = () => assert.ok(kit().passed.has(name), `the kit did not pass "${name}"\n${kit().output}`);
	if (quotes.length > 0) specTest(name, quotes, run);
	else plainTest(name, run);
}

kitTest(
	"in a terminal: two commands, and the badge beside the labels",
	covers(
		"claude-plugin.md",
		"The Claude plugin, called the plugin in this file, implements the harness for Claude Code.",
		"The plugin shows the badge at the right end of Claude Code's footer.",
	),
);
for (const surface of ["headless", "the desktop app"]) {
	kitTest(
		`outside a terminal the mod does nothing: ${surface}`,
		covers("claude-plugin.md", "The workflow governs only sessions in the terminal.", "In every other session, headless ones included, the workflow stays off."),
	);
}
kitTest(
	"the verdict replaces what Claude Code would do with the call, but for a deny rule of the human",
	covers(
		"claude-plugin.md",
		"The permission mode changes none of these decisions.",
		"A deny rule in the human's Claude Code settings still refuses a call, in every state and in repair mode.",
	),
);
kitTest("the tool's own word on read-only reaches the verdict");
kitTest("a refused call never runs", covers("harness.md", "the harness refuses every call of the tool."));
kitTest("a check that cannot decide refuses the call", covers("claude-plugin.md", "When the plugin fails to decide on a tool call, the plugin refuses the call."));
kitTest(
	"repair and off work without the helper, and then the mod refuses nothing",
	covers("claude-plugin.md", "In repair mode and while the workflow is off, the plugin itself refuses no tool call."),
);
kitTest("while off, nothing is refused, shown or sent");
kitTest(
	"after off, the last state section stays and no new one follows",
	covers("claude-plugin.md", "After `/workflow disable`, the last state section MAY stay in the model context."),
);
kitTest(
	"a subagent is judged like the agent, and fires no event",
	covers(
		"claude-plugin.md",
		"A subagent is an agent that another agent starts inside the same session.",
		"Every rule on the tools of the agent applies to a subagent.",
		"The plugin refuses every event from a subagent.",
	),
);
kitTest(
	"the agent has the two tools beside all others, in every state, unless the workflow is off",
	covers("harness.md", "A disabled tool stays visible to the agent"),
);
kitTest(
	"the key that switches the permission mode does nothing while the workflow is on",
	covers("claude-plugin.md", "While the workflow is on, the plugin refuses every switch of the permission mode by the human."),
);
kitTest(
	"the human cannot switch the permission mode by command or setting while the workflow is on",
	covers("claude-plugin.md", "While the workflow is on, the plugin refuses every switch of the permission mode by the human."),
);
const PLAN_MODE =
	"When the workflow is on in a session that is in plan mode, the plugin tells the human to turn the workflow off, leave plan mode and turn the workflow on again.";
kitTest("when the session comes into plan mode, the human reads what to do", covers("claude-plugin.md", PLAN_MODE));
kitTest("in plan mode the human reads what to do: at the start and on turning the workflow on", covers("claude-plugin.md", PLAN_MODE));
kitTest("an event: the human and the agent read its message, and a refusal is a notification alone");
kitTest(
	"the key fires proceed, then sends the text in the input, word for word",
	covers(
		"interface.md",
		"Immediately after the state change, the harness sends the text in the input as a user message.",
		"The input text the key sends is the only user message the harness sends.",
	),
);
kitTest(
	"the text stays in the input when the state does not move or the destination has no chat",
	covers("interface.md", "When the state does not move, the text stays in the input untouched.", "When the destination has chat disabled, the text also stays."),
);
kitTest(
	"without text the key does what /proceed does",
	covers("interface.md", "When the harness does not ignore the key, the key has the same effect as typing `/proceed` without arguments.", "An empty or whitespace-only input sends no user message."),
);
kitTest(
	"with an @file mention, an image or a shortened text in the input, the key does nothing and says why",
	covers(
		"claude-plugin.md",
		"A shortened text is a text that the input shows as a placeholder, such as `[Pasted text #1 +68 lines]`.",
		"When the input holds an `@file` mention, a pasted image or a shortened text, the plugin ignores the key: the state does not move.",
		"A notification tells the human why the plugin ignored the key.",
	),
);
const NOT_SENT = covers(
	"claude-plugin.md",
	"When the plugin cannot send the text, the text returns to the input.",
	"A notification tells the human why the plugin did not send the text.",
);
kitTest("text that could not be sent comes back into the input", NOT_SENT);
kitTest(
	"two presses at once move one state and send one prompt, with text and without",
	covers("interface.md", "While a message the key sent waits for its turn, the harness treats the turn as running."),
);
kitTest("a dropped prompt counts as not sent, and the reason shows", NOT_SENT);
kitTest("a prompt box that cannot be cleared keeps the text, and no turn starts without it", NOT_SENT);
kitTest(
	"text typed after the key press stays in the input, behind a returned text",
	covers("claude-plugin.md", "Text the human typed after the key press stays in the input, behind a returned text."),
);
kitTest("a text the human changes while the key works stays with them");
kitTest(
	"the prompt of a command follows after the command, and waits until its turn has started",
	covers("interface.md", "While a message the key sent waits for its turn, the harness treats the turn as running."),
);
kitTest(
	"the key moves nothing for as long as its prompt waits for a turn",
	covers("interface.md", "While a message the key sent waits for its turn, the harness treats the turn as running."),
);
kitTest("workflow_advance answers the agent, and an error is one for the agent too");
kitTest("the agent gets the state section once, and again after a change or a compaction");
const EVERY_REQUEST = covers("harness.md", "The harness injects a dedicated section, the state section, into the model context for every model request.");
kitTest("the turn that an event of the human starts has the new state section from its first request on", EVERY_REQUEST);
kitTest("a shell command of the human starts its turn with the state section", EVERY_REQUEST);
kitTest("an event during a turn reaches its next request, also when the helper fails", EVERY_REQUEST);
kitTest("a subagent has the state section from its first request on, and learns that it fires no event", EVERY_REQUEST);
kitTest("repair works in a session whose helper never answered");
kitTest(
	"the way to S4 ends the turn, puts the plan in the place of the conversation and starts the next turn",
	covers(
		"harness.md",
		"To reset the model context, the harness removes the conversation so far from the model context.",
		"In place of the removed conversation, the harness puts the plan and every change to the scope's spec sets since the iteration started.",
	),
	covers("claude-plugin.md", "A reset of the model context MAY add the compaction lines to the transcript."),
	covers("interface.md", "A user message is only ever text the human typed and submitted, exactly as written, with nothing added."),
	covers("workflow.md", "**reset context** — the harness resets the model context."),
);
kitTest("a reset that is due while Claude Code compacts on its own gives the plan to the same turn");
kitTest("off or repair before the reset: nothing sends the agent on");
kitTest("an interrupted turn resets the model context as well, and starts no turn");
kitTest("a reset whose compaction fails leads to repair mode");
kitTest("a reset whose compaction asks nobody leads to repair mode");
kitTest("in S7, Enter sends a command and nothing else");
kitTest(
	"after S7 the agent reads the messages in the order of the events, and the new state last",
	covers("harness.md", "For every accepted event of any event table, the harness announces the outcome to the human and to the agent.", "The line enters the transcript and the model context."),
);
kitTest("a text that the key has left in the input survives S7", covers("interface.md", "When the destination has chat disabled, the text also stays."));
kitTest("after a switch of the session nothing goes by what the mod knew of the last one");
kitTest(
	"S7 takes a choice and no text, and the selector comes back",
	covers(
		"interface.md",
		"While the selector shows, the selector owns the input, so chat is unavailable rather than discouraged.",
		"A dismissed selector reopens on the next typed input, which the selector swallows.",
	),
);
kitTest("/workflow alone shows the report in a pane");
kitTest("the words behind /workflow complete from their first letter on");
kitTest(
	"a rewind asks first, and is refused with the reason or when nobody can tell",
	covers("claude-plugin.md", "The plugin refuses a rewind to a point before the session's latest accepted event."),
);
kitTest("/proceed s loads the owner after the command, and says so when that fails");
kitTest("what the harness says on its own reaches the human and the agent");
kitTest("background work reaches the gate, from its start to its end");
kitTest("the helper hears whether a turn runs, and gets one question at a time");
kitTest("the badge follows other sessions, and asks only after a change");
kitTest("/reload-plugins ends off and repair", covers("claude-plugin.md", "Claude Code's `/reload-plugins` ends the effect of `/workflow disable`."));

plainTest("every test of the kit passes and is named here", () => {
	const { output, passed } = kit();
	assert.match(output, /^ 0 fail$/m, output);
	assert.deepEqual([...passed].sort(), [...named].sort());
});

/** Hooks where an answer could refuse something, and this mod never refuses. */
const REFUSE_NOTHING = [
	"classic.Stop",
	"command.run{command=reload-plugins}",
	"session.compact",
	"state.set{plugin=engine, key=mode}",
	"tool.call",
	"tool.list",
	"tool.run{tool=workflow_state}",
];

plainTest("Claude Code accepts the mod, and every hook that refuses something also refuses when it fails", () => {
	const { status, output } = claude("validate", "--strict");
	assert.equal(status, 0, output);
	const { contents } = JSON.parse(claude("validate", "--json").stdout) as { contents: { gatingHooks?: { hook: string; hasCatch: boolean }[] }[] };
	const open = contents.flatMap(({ gatingHooks }) => gatingHooks ?? []).filter(({ hasCatch }) => !hasCatch);
	assert.deepEqual(open.map(({ hook }) => hook).sort(), REFUSE_NOTHING);
});
